'use strict';

const express = require('express');
const { getDb, logAudit } = require('../services/db');
const { getClientIp, requireAuth } = require('../services/auth');
const localForwarder = require('../services/forwarder');
const agentHub = require('../services/agentHub');

const router = express.Router();
router.use(requireAuth);

function getNodeMap() {
  const rows = getDb().prepare('SELECT id, name, host, username, ssh_port, gateway_id FROM nodes').all();
  return new Map(rows.map((r) => [r.id, r]));
}

function getGatewayMap() {
  const rows = getDb().prepare('SELECT id, name, public_host, is_local, status FROM gateways').all();
  return new Map(rows.map((r) => [r.id, r]));
}

function isLocalGateway(gwId) {
  const gw = getDb().prepare('SELECT is_local FROM gateways WHERE id = ?').get(Number(gwId));
  return !gw || Boolean(gw.is_local);
}

function serializeRule(row, nodeMap = new Map(), gwMap = new Map()) {
  const stats = agentHub.getRuleStats(row);
  const node = row.node_id ? nodeMap.get(row.node_id) : null;
  const gwId = row.gateway_id ? Number(row.gateway_id) : 1;
  const gw = gwMap.get(gwId);
  return {
    id: row.id,
    name: row.name,
    nodeId: row.node_id || null,
    nodeName: node ? node.name : null,
    nodeUsername: node ? node.username : null,
    gatewayId: gwId,
    gatewayName: gw ? gw.name : null,
    gatewayPublicHost: gw ? (gw.public_host || '') : '',
    gatewayIsLocal: gw ? Boolean(gw.is_local) : true,
    protocol: row.protocol,
    listenHost: row.listen_host,
    listenPort: row.listen_port,
    targetHost: row.target_host,
    targetPort: row.target_port,
    enabled: Boolean(row.enabled),
    notes: row.notes || '',
    status: stats.status,
    activeConnections: stats.active_connections,
    bytesIn: stats.bytes_in,
    bytesOut: stats.bytes_out,
    speedIn: Number(stats.speed_in || 0),
    speedOut: Number(stats.speed_out || 0),
    totalConnections: stats.total_connections,
    lastError: stats.last_error,
    startedAt: stats.started_at,
    protocolsActive: stats.protocols_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateRuleInput(body) {
  const db = getDb();
  const nodeId = body?.nodeId ? Number(body.nodeId) : null;
  let node = null;
  if (nodeId) {
    node = db.prepare('SELECT id, name, host, ssh_port, gateway_id FROM nodes WHERE id = ?').get(nodeId);
    if (!node) return { error: '所选目标节点不存在' };
  }

  let gatewayId = body?.gatewayId ? Number(body.gatewayId) : (node?.gateway_id || localForwarder.getLocalGatewayId());
  if (!gatewayId) return { error: '请先在「转发机」页面添加至少一台转发机' };
  const gw = db.prepare('SELECT id FROM gateways WHERE id = ?').get(gatewayId);
  if (!gw) return { error: '所选转发机（网关）不存在' };

  const protocol = String(body?.protocol || 'tcp').toLowerCase();
  if (!['tcp', 'udp', 'both'].includes(protocol)) {
    return { error: '协议仅支持 tcp、udp 或 both' };
  }

  const listenHost = String(body?.listenHost || '0.0.0.0').trim() || '0.0.0.0';
  const listenPort = Number(body?.listenPort);
  const targetHost = String(body?.targetHost || (node ? node.host : '')).trim();
  const targetPort = Number(body?.targetPort);
  const name = String(body?.name || (node ? `${node.name}:${targetPort}` : `${targetHost}:${targetPort}`)).trim();
  const enabled = body?.enabled === undefined ? true : Boolean(body.enabled);
  const notes = String(body?.notes || '').trim();

  if (!Number.isInteger(listenPort) || listenPort < 1 || listenPort > 65535) {
    return { error: '公网监听端口必须是 1-65535 之间的整数' };
  }
  if (!targetHost || /[\s\/\\]/.test(targetHost)) {
    return { error: '请填写有效的目标 IP 或域名' };
  }
  if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    return { error: '目标端口必须是 1-65535 之间的整数' };
  }

  return {
    data: { name, nodeId, gatewayId, protocol, listenHost, listenPort, targetHost, targetPort, enabled, notes },
  };
}

function checkRuleConflict(gatewayId, protocol, listenPort, listenHost, excludeId = null) {
  const existing = getDb()
    .prepare('SELECT id, name, protocol, listen_host, listen_port FROM rules WHERE gateway_id = ? AND listen_port = ?')
    .all(Number(gatewayId), listenPort);
  for (const r of existing) {
    if (excludeId && r.id === excludeId) continue;
    const protoOverlap = protocol === 'both' || r.protocol === 'both' || protocol === r.protocol;
    const hostOverlap =
      listenHost === '0.0.0.0' ||
      r.listen_host === '0.0.0.0' ||
      listenHost === '::' ||
      r.listen_host === '::' ||
      listenHost === r.listen_host;
    if (protoOverlap && hostOverlap) {
      return `该转发机上监听端口 ${listenPort} (${protocol.toUpperCase()}) 与规则「${r.name}」冲突`;
    }
  }
  return null;
}

async function applyRuleChange(ruleRow, enabled) {
  if (isLocalGateway(ruleRow.gateway_id)) {
    if (enabled) return localForwarder.startRule(ruleRow);
    await localForwarder.stopRule(ruleRow.id);
    return { ok: true, error: '' };
  }
  const synced = agentHub.syncGatewayRules(ruleRow.gateway_id);
  if (enabled && !synced) {
    return { ok: true, error: '已保存，等待该转发机 Agent 上线后自动生效' };
  }
  return { ok: true, error: '' };
}

router.get('/suggest-port', (req, res) => {
  const base = req.query.base ? Number(req.query.base) : null;
  const gatewayId = req.query.gatewayId ? Number(req.query.gatewayId) : null;
  const port = localForwarder.suggestFreePort(base, gatewayId);
  res.json({ port });
});

router.get('/', (req, res) => {
  const rules = getDb().prepare('SELECT * FROM rules ORDER BY id DESC').all();
  const nodeMap = getNodeMap();
  const gwMap = getGatewayMap();
  res.json({
    rules: rules.map((r) => serializeRule(r, nodeMap, gwMap)),
    exposedPorts: agentHub.getExposedPortsSummary(),
  });
});

router.post('/quick-ssh', async (req, res) => {
  const nodeId = Number(req.body?.nodeId);
  const db = getDb();
  const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId);
  if (!node) return res.status(404).json({ error: '节点不存在' });

  const gwId = node.gateway_id || localForwarder.getLocalGatewayId();
  const existing = db
    .prepare(
      "SELECT * FROM rules WHERE (node_id = ? OR (gateway_id = ? AND target_host = ?)) AND target_port = ? AND (protocol = 'tcp' OR protocol = 'both') LIMIT 1"
    )
    .get(node.id, gwId, node.host, node.ssh_port || 22);
  if (existing) {
    return res.json({
      ok: true,
      alreadyExists: true,
      rule: serializeRule(existing, getNodeMap(), getGatewayMap()),
    });
  }

  const preferredBase = 10022 + Math.max(0, node.id - 1);
  let listenPort = req.body?.listenPort ? Number(req.body.listenPort) : localForwarder.suggestFreePort(preferredBase, gwId);
  if (!listenPort) listenPort = localForwarder.suggestFreePort(10000, gwId);
  if (!listenPort) return res.status(400).json({ error: '没有可用的空闲端口' });

  const conflict = checkRuleConflict(gwId, 'tcp', listenPort, '0.0.0.0');
  if (conflict) return res.status(409).json({ error: conflict });

  const now = Date.now();
  const name = `${node.name} SSH`;
  const result = db
    .prepare(
      `INSERT INTO rules (name, node_id, gateway_id, protocol, listen_host, listen_port, target_host, target_port, enabled, notes, created_at, updated_at)
       VALUES (?, ?, ?, 'tcp', '0.0.0.0', ?, ?, ?, 1, '一键创建的 SSH 转发规则', ?, ?)`
    )
    .run(name, node.id, gwId, listenPort, node.host, node.ssh_port || 22, now, now);

  const ruleRow = db.prepare('SELECT * FROM rules WHERE id = ?').get(result.lastInsertRowid);
  const startRes = await applyRuleChange(ruleRow, true);

  logAudit('rule.quick_ssh', {
    target: `${name} (${listenPort} -> ${node.host}:${node.ssh_port || 22})`,
    detail: startRes.ok ? (startRes.error || '已启动') : startRes.error,
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.status(201).json({
    ok: startRes.ok,
    error: startRes.error || undefined,
    rule: serializeRule(ruleRow, getNodeMap(), getGatewayMap()),
  });
});

router.post('/quick-rdp', async (req, res) => {
  const nodeId = Number(req.body?.nodeId);
  const db = getDb();
  const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId);
  if (!node) return res.status(404).json({ error: '节点不存在' });

  const gwId = node.gateway_id || localForwarder.getLocalGatewayId();
  const targetPort = Number(node.ssh_port || 3389);
  const existing = db
    .prepare(
      'SELECT * FROM rules WHERE (node_id = ? OR (gateway_id = ? AND target_host = ?)) AND target_port = ? LIMIT 1'
    )
    .get(node.id, gwId, node.host, targetPort);
  if (existing) {
    return res.json({
      ok: true,
      alreadyExists: true,
      rule: serializeRule(existing, getNodeMap(), getGatewayMap()),
    });
  }

  const preferredBase = 13389 + Math.max(0, node.id - 1);
  let listenPort = req.body?.listenPort ? Number(req.body.listenPort) : localForwarder.suggestFreePort(preferredBase, gwId);
  if (!listenPort) listenPort = localForwarder.suggestFreePort(10000, gwId);
  if (!listenPort) return res.status(400).json({ error: '没有可用的空闲端口' });

  const conflict = checkRuleConflict(gwId, 'both', listenPort, '0.0.0.0');
  if (conflict) return res.status(409).json({ error: conflict });

  const now = Date.now();
  const name = `${node.name} RDP`;
  const result = db
    .prepare(
      `INSERT INTO rules (name, node_id, gateway_id, protocol, listen_host, listen_port, target_host, target_port, enabled, notes, created_at, updated_at)
       VALUES (?, ?, ?, 'both', '0.0.0.0', ?, ?, ?, 1, '一键创建的远程桌面转发规则', ?, ?)`
    )
    .run(name, node.id, gwId, listenPort, node.host, targetPort, now, now);

  const ruleRow = db.prepare('SELECT * FROM rules WHERE id = ?').get(result.lastInsertRowid);
  const startRes = await applyRuleChange(ruleRow, true);

  logAudit('rule.quick_rdp', {
    target: `${name} (${listenPort} -> ${node.host}:${targetPort})`,
    detail: startRes.ok ? (startRes.error || '已启动') : startRes.error,
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.status(201).json({
    ok: startRes.ok,
    error: startRes.error || undefined,
    rule: serializeRule(ruleRow, getNodeMap(), getGatewayMap()),
  });
});

router.post('/', async (req, res) => {
  const parsed = validateRuleInput(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const d = parsed.data;

  const conflict = checkRuleConflict(d.gatewayId, d.protocol, d.listenPort, d.listenHost);
  if (conflict) return res.status(409).json({ error: conflict });

  const now = Date.now();
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO rules (name, node_id, gateway_id, protocol, listen_host, listen_port, target_host, target_port, enabled, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.name,
      d.nodeId,
      d.gatewayId,
      d.protocol,
      d.listenHost,
      d.listenPort,
      d.targetHost,
      d.targetPort,
      d.enabled ? 1 : 0,
      d.notes,
      now,
      now
    );

  const ruleRow = db.prepare('SELECT * FROM rules WHERE id = ?').get(result.lastInsertRowid);
  const startRes = await applyRuleChange(ruleRow, d.enabled);

  logAudit('rule.create', {
    target: `${d.name} (${d.protocol.toUpperCase()} :${d.listenPort} -> ${d.targetHost}:${d.targetPort})`,
    detail: d.enabled ? (startRes.error || '已启动') : '已创建(停用)',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.status(201).json({
    ok: startRes.ok,
    warning: startRes.error || undefined,
    rule: serializeRule(ruleRow, getNodeMap(), getGatewayMap()),
  });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  const parsed = validateRuleInput({
    name: existing.name,
    nodeId: existing.node_id,
    gatewayId: existing.gateway_id,
    protocol: existing.protocol,
    listenHost: existing.listen_host,
    listenPort: existing.listen_port,
    targetHost: existing.target_host,
    targetPort: existing.target_port,
    notes: existing.notes,
    enabled: Boolean(existing.enabled),
    ...req.body,
  });
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const d = parsed.data;

  const conflict = checkRuleConflict(d.gatewayId, d.protocol, d.listenPort, d.listenHost, id);
  if (conflict) return res.status(409).json({ error: conflict });

  const oldGwId = Number(existing.gateway_id);
  db.prepare(
    `UPDATE rules SET name=?, node_id=?, gateway_id=?, protocol=?, listen_host=?, listen_port=?, target_host=?, target_port=?, enabled=?, notes=?, updated_at=? WHERE id=?`
  ).run(
    d.name,
    d.nodeId,
    d.gatewayId,
    d.protocol,
    d.listenHost,
    d.listenPort,
    d.targetHost,
    d.targetPort,
    d.enabled ? 1 : 0,
    d.notes,
    Date.now(),
    id
  );

  // If moved across gateways, stop/sync old gateway too
  if (oldGwId !== d.gatewayId) {
    if (isLocalGateway(oldGwId)) await localForwarder.stopRule(id);
    else agentHub.syncGatewayRules(oldGwId);
  }

  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  const startRes = await applyRuleChange(updated, d.enabled);

  logAudit('rule.update', {
    target: `${d.name} (${d.protocol.toUpperCase()} :${d.listenPort} -> ${d.targetHost}:${d.targetPort})`,
    detail: d.enabled ? (startRes.error || '已更新并运行') : '已更新(停用)',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.json({
    ok: startRes.ok,
    warning: startRes.error || undefined,
    rule: serializeRule(updated, getNodeMap(), getGatewayMap()),
  });
});

router.post('/:id/toggle', async (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  const nextEnabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !existing.enabled;
  db.prepare('UPDATE rules SET enabled = ?, updated_at = ? WHERE id = ?').run(nextEnabled ? 1 : 0, Date.now(), id);
  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  const startRes = await applyRuleChange(updated, nextEnabled);

  logAudit(nextEnabled ? 'rule.start' : 'rule.stop', {
    target: `${updated.name} (:${updated.listen_port})`,
    detail: startRes.error || '',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.json({
    ok: startRes.ok,
    warning: startRes.error || undefined,
    rule: serializeRule(updated, getNodeMap(), getGatewayMap()),
  });
});

router.post('/:id/restart', async (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  db.prepare('UPDATE rules SET enabled = 1, updated_at = ? WHERE id = ?').run(Date.now(), id);
  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  const startRes = await applyRuleChange(updated, true);

  logAudit('rule.restart', {
    target: `${updated.name} (:${updated.listen_port})`,
    detail: startRes.error || '',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.json({
    ok: startRes.ok,
    warning: startRes.error || undefined,
    rule: serializeRule(updated, getNodeMap(), getGatewayMap()),
  });
});

router.post('/:id/reset-traffic', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  if (isLocalGateway(existing.gateway_id)) {
    localForwarder.resetRuleTraffic(id);
  } else {
    agentHub.resetRemoteRuleTraffic(existing.gateway_id, id);
  }

  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  logAudit('rule.reset_traffic', {
    target: `${updated.name} (:${updated.listen_port})`,
    ip: getClientIp(req),
    username: req.user.username,
  });
  res.json({ ok: true, rule: serializeRule(updated, getNodeMap(), getGatewayMap()) });
});

router.post('/:id/probe', async (req, res) => {
  const id = Number(req.params.id);
  const row = getDb().prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '规则不存在' });

  if (row.protocol === 'udp') {
    return res.json({ ok: true, note: 'UDP 为无连接协议，请通过实际客户端验证连通性' });
  }
  try {
    const result = isLocalGateway(row.gateway_id)
      ? await localForwarder.testTcpTarget(row.target_host, row.target_port)
      : await agentHub.sendRpc(row.gateway_id, 'rule.probe', { host: row.target_host, port: row.target_port }, 10000);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.post('/batch', async (req, res) => {
  const action = String(req.body?.action || '');
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  const db = getDb();

  let targetRows = [];
  if (ids.length > 0) {
    const placeholders = ids.map(() => '?').join(',');
    targetRows = db.prepare(`SELECT * FROM rules WHERE id IN (${placeholders})`).all(...ids);
  } else {
    targetRows = db.prepare('SELECT * FROM rules').all();
  }

  if (action !== 'start' && action !== 'stop') {
    return res.status(400).json({ error: '不支持的批量操作' });
  }

  const nextEnabled = action === 'start' ? 1 : 0;
  const affectedRemoteGws = new Set();
  for (const r of targetRows) {
    db.prepare('UPDATE rules SET enabled = ?, updated_at = ? WHERE id = ?').run(nextEnabled, Date.now(), r.id);
    if (isLocalGateway(r.gateway_id)) {
      if (nextEnabled) await localForwarder.startRule({ ...r, enabled: 1 });
      else await localForwarder.stopRule(r.id);
    } else {
      affectedRemoteGws.add(Number(r.gateway_id));
    }
  }
  for (const gwId of affectedRemoteGws) {
    agentHub.syncGatewayRules(gwId);
  }

  logAudit(`rule.batch_${action}`, {
    detail: `影响 ${targetRows.length} 条规则`,
    ip: getClientIp(req),
    username: req.user.username,
  });

  const all = db.prepare('SELECT * FROM rules ORDER BY id DESC').all();
  res.json({ ok: true, rules: all.map((r) => serializeRule(r, getNodeMap(), getGatewayMap())) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  db.prepare('DELETE FROM rules WHERE id = ?').run(id);
  if (isLocalGateway(existing.gateway_id)) {
    await localForwarder.stopRule(id);
  } else {
    agentHub.syncGatewayRules(existing.gateway_id);
  }

  logAudit('rule.delete', {
    target: `${existing.name} (${existing.protocol.toUpperCase()} :${existing.listen_port} -> ${existing.target_host}:${existing.target_port})`,
    ip: getClientIp(req),
    username: req.user.username,
  });
  res.json({ ok: true });
});

module.exports = router;
module.exports.serializeRule = serializeRule;
module.exports.getNodeMap = getNodeMap;
module.exports.getGatewayMap = getGatewayMap;
