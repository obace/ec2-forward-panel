'use strict';

const express = require('express');
const { getDb, logAudit } = require('../services/db');
const { getClientIp, requireAuth } = require('../services/auth');
const forwarder = require('../services/forwarder');

const router = express.Router();
router.use(requireAuth);

function serializeRule(row, nodeMap = new Map()) {
  const stats = forwarder.getStatsForRule(row);
  const node = row.node_id ? nodeMap.get(row.node_id) : null;
  return {
    id: row.id,
    name: row.name,
    nodeId: row.node_id || null,
    nodeName: node ? node.name : null,
    nodeUsername: node ? node.username : null,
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
    totalConnections: stats.total_connections,
    lastError: stats.last_error,
    startedAt: stats.started_at,
    protocolsActive: stats.protocols_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getNodeMap() {
  const rows = getDb().prepare('SELECT id, name, host, username, ssh_port FROM nodes').all();
  return new Map(rows.map((r) => [r.id, r]));
}

function validateRuleInput(body) {
  const db = getDb();
  const nodeId = body?.nodeId ? Number(body.nodeId) : null;
  let node = null;
  if (nodeId) {
    node = db.prepare('SELECT id, name, host, ssh_port FROM nodes WHERE id = ?').get(nodeId);
    if (!node) return { error: '所选内网节点不存在' };
  }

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
    return { error: '请填写有效的目标内网 IP 或主机名' };
  }
  if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    return { error: '目标内网端口必须是 1-65535 之间的整数' };
  }

  return {
    data: { name, nodeId, protocol, listenHost, listenPort, targetHost, targetPort, enabled, notes },
  };
}

function checkRuleConflict(protocol, listenPort, listenHost, excludeId = null) {
  const existing = getDb()
    .prepare('SELECT id, name, protocol, listen_host, listen_port FROM rules WHERE listen_port = ?')
    .all(listenPort);
  for (const r of existing) {
    if (excludeId && r.id === excludeId) continue;
    const protoOverlap =
      protocol === 'both' || r.protocol === 'both' || protocol === r.protocol;
    const hostOverlap =
      listenHost === '0.0.0.0' ||
      r.listen_host === '0.0.0.0' ||
      listenHost === '::' ||
      r.listen_host === '::' ||
      listenHost === r.listen_host;
    if (protoOverlap && hostOverlap) {
      return `监听端口 ${listenPort} (${protocol.toUpperCase()}) 与规则「${r.name}」冲突`;
    }
  }
  return null;
}

router.get('/suggest-port', (req, res) => {
  const base = req.query.base ? Number(req.query.base) : null;
  const port = forwarder.suggestFreePort(base);
  res.json({ port });
});

router.get('/', (req, res) => {
  const rules = getDb().prepare('SELECT * FROM rules ORDER BY id DESC').all();
  const nodeMap = getNodeMap();
  res.json({
    rules: rules.map((r) => serializeRule(r, nodeMap)),
    exposedPorts: forwarder.getExposedPortsSummary(),
  });
});

router.post('/quick-ssh', async (req, res) => {
  const nodeId = Number(req.body?.nodeId);
  const db = getDb();
  const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId);
  if (!node) return res.status(404).json({ error: '节点不存在' });

  const existing = db
    .prepare(
      "SELECT * FROM rules WHERE node_id = ? AND target_port = ? AND (protocol = 'tcp' OR protocol = 'both') LIMIT 1"
    )
    .get(node.id, node.ssh_port || 22);
  if (existing) {
    return res.json({
      ok: true,
      alreadyExists: true,
      rule: serializeRule(existing, getNodeMap()),
    });
  }

  // Pick nice port like 10022, 10023...
  const preferredBase = 10022 + Math.max(0, node.id - 1);
  let listenPort = req.body?.listenPort ? Number(req.body.listenPort) : forwarder.suggestFreePort(preferredBase);
  if (!listenPort) listenPort = forwarder.suggestFreePort(10000);
  if (!listenPort) return res.status(400).json({ error: '没有可用的空闲端口' });

  const conflict = checkRuleConflict('tcp', listenPort, '0.0.0.0');
  if (conflict) return res.status(409).json({ error: conflict });

  const now = Date.now();
  const name = `${node.name} SSH`;
  const result = db
    .prepare(
      `INSERT INTO rules (name, node_id, protocol, listen_host, listen_port, target_host, target_port, enabled, notes, created_at, updated_at)
       VALUES (?, ?, 'tcp', '0.0.0.0', ?, ?, ?, 1, '一键创建的 SSH 转发规则', ?, ?)`
    )
    .run(name, node.id, listenPort, node.host, node.ssh_port || 22, now, now);

  const ruleRow = db.prepare('SELECT * FROM rules WHERE id = ?').get(result.lastInsertRowid);
  const startRes = await forwarder.startRule(ruleRow);

  logAudit('rule.quick_ssh', {
    target: `${name} (${listenPort} -> ${node.host}:${node.ssh_port || 22})`,
    detail: startRes.ok ? '已启动' : startRes.error,
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.status(201).json({
    ok: startRes.ok,
    error: startRes.error || undefined,
    rule: serializeRule(ruleRow, getNodeMap()),
  });
});

router.post('/quick-rdp', async (req, res) => {
  const nodeId = Number(req.body?.nodeId);
  const db = getDb();
  const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId);
  if (!node) return res.status(404).json({ error: '节点不存在' });

  const targetPort = Number(node.ssh_port || 3389);
  const existing = db
    .prepare('SELECT * FROM rules WHERE node_id = ? AND target_port = ? LIMIT 1')
    .get(node.id, targetPort);
  if (existing) {
    return res.json({
      ok: true,
      alreadyExists: true,
      rule: serializeRule(existing, getNodeMap()),
    });
  }

  const preferredBase = 13389 + Math.max(0, node.id - 1);
  let listenPort = req.body?.listenPort ? Number(req.body.listenPort) : forwarder.suggestFreePort(preferredBase);
  if (!listenPort) listenPort = forwarder.suggestFreePort(10000);
  if (!listenPort) return res.status(400).json({ error: '没有可用的空闲端口' });

  const conflict = checkRuleConflict('both', listenPort, '0.0.0.0');
  if (conflict) return res.status(409).json({ error: conflict });

  const now = Date.now();
  const name = `${node.name} RDP`;
  const result = db
    .prepare(
      `INSERT INTO rules (name, node_id, protocol, listen_host, listen_port, target_host, target_port, enabled, notes, created_at, updated_at)
       VALUES (?, ?, 'both', '0.0.0.0', ?, ?, ?, 1, '一键创建的远程桌面转发规则', ?, ?)`
    )
    .run(name, node.id, listenPort, node.host, targetPort, now, now);

  const ruleRow = db.prepare('SELECT * FROM rules WHERE id = ?').get(result.lastInsertRowid);
  const startRes = await forwarder.startRule(ruleRow);

  logAudit('rule.quick_rdp', {
    target: `${name} (${listenPort} -> ${node.host}:${targetPort})`,
    detail: startRes.ok ? '已启动' : startRes.error,
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.status(201).json({
    ok: startRes.ok,
    error: startRes.error || undefined,
    rule: serializeRule(ruleRow, getNodeMap()),
  });
});

router.post('/', async (req, res) => {
  const parsed = validateRuleInput(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const d = parsed.data;

  const conflict = checkRuleConflict(d.protocol, d.listenPort, d.listenHost);
  if (conflict) return res.status(409).json({ error: conflict });

  const now = Date.now();
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO rules (name, node_id, protocol, listen_host, listen_port, target_host, target_port, enabled, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      d.name,
      d.nodeId,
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
  let startRes = { ok: true, error: '' };
  if (d.enabled) {
    startRes = await forwarder.startRule(ruleRow);
  }

  logAudit('rule.create', {
    target: `${d.name} (${d.protocol.toUpperCase()} :${d.listenPort} -> ${d.targetHost}:${d.targetPort})`,
    detail: d.enabled ? (startRes.ok ? '已启动' : `启动异常: ${startRes.error}`) : '已创建(停用)',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.status(201).json({
    ok: startRes.ok,
    warning: startRes.ok ? undefined : startRes.error,
    rule: serializeRule(ruleRow, getNodeMap()),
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

  const conflict = checkRuleConflict(d.protocol, d.listenPort, d.listenHost, id);
  if (conflict) return res.status(409).json({ error: conflict });

  db.prepare(
    `UPDATE rules SET name=?, node_id=?, protocol=?, listen_host=?, listen_port=?, target_host=?, target_port=?, enabled=?, notes=?, updated_at=? WHERE id=?`
  ).run(
    d.name,
    d.nodeId,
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

  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  let startRes = { ok: true, error: '' };
  if (d.enabled) {
    startRes = await forwarder.startRule(updated);
  } else {
    await forwarder.stopRule(id, true);
  }

  logAudit('rule.update', {
    target: `${d.name} (${d.protocol.toUpperCase()} :${d.listenPort} -> ${d.targetHost}:${d.targetPort})`,
    detail: d.enabled ? (startRes.ok ? '已更新并运行' : `启动异常: ${startRes.error}`) : '已更新(停用)',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.json({
    ok: startRes.ok,
    warning: startRes.ok ? undefined : startRes.error,
    rule: serializeRule(updated, getNodeMap()),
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

  let startRes = { ok: true, error: '' };
  if (nextEnabled) {
    startRes = await forwarder.startRule(updated);
  } else {
    await forwarder.stopRule(id, true);
  }

  logAudit(nextEnabled ? 'rule.start' : 'rule.stop', {
    target: `${updated.name} (:${updated.listen_port})`,
    detail: startRes.error || '',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.json({
    ok: startRes.ok,
    warning: startRes.ok ? undefined : startRes.error,
    rule: serializeRule(updated, getNodeMap()),
  });
});

router.post('/:id/restart', async (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  db.prepare('UPDATE rules SET enabled = 1, updated_at = ? WHERE id = ?').run(Date.now(), id);
  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  const startRes = await forwarder.startRule(updated);

  logAudit('rule.restart', {
    target: `${updated.name} (:${updated.listen_port})`,
    detail: startRes.error || '',
    ip: getClientIp(req),
    username: req.user.username,
  });

  res.json({
    ok: startRes.ok,
    warning: startRes.ok ? undefined : startRes.error,
    rule: serializeRule(updated, getNodeMap()),
  });
});

router.post('/:id/reset-traffic', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  forwarder.resetRuleTraffic(id);
  const updated = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  logAudit('rule.reset_traffic', {
    target: `${updated.name} (:${updated.listen_port})`,
    ip: getClientIp(req),
    username: req.user.username,
  });
  res.json({ ok: true, rule: serializeRule(updated, getNodeMap()) });
});

router.post('/:id/probe', async (req, res) => {
  const id = Number(req.params.id);
  const row = getDb().prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '规则不存在' });

  if (row.protocol === 'udp') {
    return res.json({ ok: true, note: 'UDP 为无连接协议，请通过实际客户端验证连通性' });
  }
  const result = await forwarder.testTcpTarget(row.target_host, row.target_port);
  res.json(result);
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

  if (action === 'start') {
    for (const r of targetRows) {
      db.prepare('UPDATE rules SET enabled = 1, updated_at = ? WHERE id = ?').run(Date.now(), r.id);
      await forwarder.startRule({ ...r, enabled: 1 });
    }
  } else if (action === 'stop') {
    for (const r of targetRows) {
      db.prepare('UPDATE rules SET enabled = 0, updated_at = ? WHERE id = ?').run(Date.now(), r.id);
      await forwarder.stopRule(r.id, true);
    }
  } else {
    return res.status(400).json({ error: '不支持的批量操作' });
  }

  logAudit(`rule.batch_${action}`, {
    detail: `影响 ${targetRows.length} 条规则`,
    ip: getClientIp(req),
    username: req.user.username,
  });

  const all = db.prepare('SELECT * FROM rules ORDER BY id DESC').all();
  res.json({ ok: true, rules: all.map((r) => serializeRule(r, getNodeMap())) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM rules WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '规则不存在' });

  await forwarder.stopRule(id, true);
  db.prepare('DELETE FROM rules WHERE id = ?').run(id);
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
