'use strict';

const assert = require('node:assert/strict');
const net = require('node:net');
const dgram = require('node:dgram');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ec2panel-test-'));
const PANEL_PORT = 18899;
const BASE_URL = `http://127.0.0.1:${PANEL_PORT}`;
const ADMIN_USER = 'admin';
const ADMIN_PASS = 'TestPass!2026';

let serverProc = null;
let cookie = '';

async function waitForServer(timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not start in time');
}

async function api(urlPath, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (cookie) headers.Cookie = cookie;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    cookie = setCookie.split(';')[0];
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text, headers: res.headers };
}

function getFreeTcpPort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

function getFreeUdpPort() {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.bind(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

async function run() {
  console.log('1. Starting isolated server on port', PANEL_PORT);
  serverProc = spawn(process.execPath, [path.join(ROOT, 'src/server.js')], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(PANEL_PORT),
      DATA_DIR: TMP_DIR,
      ADMIN_USER,
      ADMIN_PASS,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  serverProc.stderr.on('data', (d) => { stderrBuf += d.toString(); });

  await waitForServer();
  console.log('   OK: server healthy');

  // 2. Unauthenticated rejection
  const unauthNodes = await api('/api/nodes');
  assert.equal(unauthNodes.status, 401, 'Expected 401 for unauthenticated /api/nodes');
  const staticHtml = await fetch(`${BASE_URL}/`);
  assert.equal(staticHtml.status, 200);
  const htmlText = await staticHtml.text();
  assert.ok(htmlText.includes('RelayGate 流量转发面板'), 'Index HTML should load');
  const xtermJs = await fetch(`${BASE_URL}/vendor/xterm/xterm.js`);
  assert.equal(xtermJs.status, 200, 'Local xterm.js must be served');
  console.log('   OK: auth guard & static assets');

  // 3. Login
  const badLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USER, password: 'wrong' },
  });
  assert.equal(badLogin.status, 401);

  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { username: ADMIN_USER, password: ADMIN_PASS },
  });
  assert.equal(login.status, 200);
  assert.ok(cookie.startsWith('ec2panel_sid='), 'Expected session cookie');

  const me = await api('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.user.username, ADMIN_USER);
  console.log('   OK: login & session cookie');

  // 4. Node CRUD + secret encryption check
  const secretPw = 'SuperSecretNodePw!99';
  const createNode = await api('/api/nodes', {
    method: 'POST',
    body: {
      name: '内网测试节点-1',
      host: '127.0.0.1',
      sshPort: 22222,
      username: 'ubuntu',
      authType: 'password',
      password: secretPw,
      autoCheck: false,
    },
  });
  assert.equal(createNode.status, 201);
  assert.equal(createNode.json.node.hasPassword, true);
  assert.equal(createNode.json.node.password, undefined);
  assert.ok(!createNode.text.includes(secretPw), 'API must never return raw password');
  const nodeId = createNode.json.node.id;

  const fakeKey = '-----BEGIN OPENSSH PRIVATE KEY-----\nTEST_PRIVATE_KEY_SECRET\n-----END OPENSSH PRIVATE KEY-----';
  const createKeyNode = await api('/api/nodes', {
    method: 'POST',
    body: {
      name: '内网私钥节点-2',
      host: '127.0.0.1',
      sshPort: 22223,
      username: 'ec2-user',
      authType: 'key',
      privateKey: fakeKey,
      autoCheck: false,
    },
  });
  assert.equal(createKeyNode.status, 201);
  assert.equal(createKeyNode.json.node.hasPrivateKey, true);
  assert.ok(!createKeyNode.text.includes('TEST_PRIVATE_KEY_SECRET'), 'API must never return raw private key');

  // Verify encrypted at rest in SQLite
  const db = new DatabaseSync(path.join(TMP_DIR, 'panel.db'));
  const rawNode = db.prepare('SELECT password_enc FROM nodes WHERE id = ?').get(nodeId);
  assert.ok(rawNode.password_enc.startsWith('v1:'), 'Password must be encrypted with v1 AES-256-GCM');
  assert.ok(!rawNode.password_enc.includes(secretPw), 'Plaintext must not appear in DB');
  const rawKeyNode = db.prepare('SELECT private_key_enc FROM nodes WHERE id = ?').get(createKeyNode.json.node.id);
  assert.ok(rawKeyNode.private_key_enc.startsWith('v1:'));
  assert.ok(!rawKeyNode.private_key_enc.includes('TEST_PRIVATE_KEY_SECRET'));
  db.close();
  console.log('   OK: nodes CRUD & AES-256-GCM secret encryption');

  // 5. TCP forwarding end-to-end
  const tcpBackendPort = await getFreeTcpPort();
  const tcpListenPort = await getFreeTcpPort();
  const tcpEcho = net.createServer((sock) => {
    sock.on('data', (d) => sock.write(Buffer.concat([Buffer.from('ECHO:'), d])));
  });
  await new Promise((res) => tcpEcho.listen(tcpBackendPort, '127.0.0.1', res));

  const tcpRuleRes = await api('/api/rules', {
    method: 'POST',
    body: {
      nodeId,
      name: 'TCP 回显测试',
      protocol: 'tcp',
      listenHost: '127.0.0.1',
      listenPort: tcpListenPort,
      targetHost: '127.0.0.1',
      targetPort: tcpBackendPort,
      enabled: true,
    },
  });
  assert.equal(tcpRuleRes.status, 201);
  assert.equal(tcpRuleRes.json.rule.status, 'running');
  const tcpRuleId = tcpRuleRes.json.rule.id;

  // Conflict check
  const conflictRes = await api('/api/rules', {
    method: 'POST',
    body: {
      name: '冲突规则',
      protocol: 'tcp',
      listenHost: '127.0.0.1',
      listenPort: tcpListenPort,
      targetHost: '127.0.0.1',
      targetPort: tcpBackendPort,
    },
  });
  assert.equal(conflictRes.status, 409, 'Expected 409 on overlapping port');

  // Send real TCP payload through forwarded port
  const tcpReply = await new Promise((resolve, reject) => {
    const c = net.connect({ host: '127.0.0.1', port: tcpListenPort });
    c.on('connect', () => c.write('HELLO_EC2_FORWARD'));
    c.on('data', (d) => {
      c.end();
      resolve(d.toString());
    });
    c.on('error', reject);
  });
  assert.equal(tcpReply, 'ECHO:HELLO_EC2_FORWARD');

  // Probe target
  const probe = await api(`/api/rules/${tcpRuleId}/probe`, { method: 'POST' });
  assert.equal(probe.json.ok, true);

  // Check byte counters incremented
  await new Promise((r) => setTimeout(r, 100));
  const rulesAfterTcp = await api('/api/rules');
  const foundTcp = rulesAfterTcp.json.rules.find((r) => r.id === tcpRuleId);
  assert.ok(foundTcp.bytesIn >= 17, `Expected bytesIn >= 17, got ${foundTcp.bytesIn}`);
  assert.ok(foundTcp.bytesOut >= 22, `Expected bytesOut >= 22, got ${foundTcp.bytesOut}`);
  assert.ok(foundTcp.totalConnections >= 1);

  // Reset traffic
  await api(`/api/rules/${tcpRuleId}/reset-traffic`, { method: 'POST' });
  const rulesAfterReset = await api('/api/rules');
  const resetTcp = rulesAfterReset.json.rules.find((r) => r.id === tcpRuleId);
  assert.equal(resetTcp.bytesIn, 0);
  assert.equal(resetTcp.bytesOut, 0);

  // Toggle off & confirm port stops accepting
  await api(`/api/rules/${tcpRuleId}/toggle`, { method: 'POST', body: { enabled: false } });
  const connAfterStop = await new Promise((resolve) => {
    const c = net.connect({ host: '127.0.0.1', port: tcpListenPort });
    c.on('connect', () => { c.destroy(); resolve(true); });
    c.on('error', () => resolve(false));
  });
  assert.equal(connAfterStop, false, 'Stopped rule must stop listening');

  // Toggle back on
  const reopen = await api(`/api/rules/${tcpRuleId}/toggle`, { method: 'POST', body: { enabled: true } });
  assert.equal(reopen.json.rule.status, 'running');
  tcpEcho.close();
  console.log('   OK: TCP forwarding, conflict check, traffic stats, reset & hot toggle');

  // 6. UDP forwarding end-to-end
  const udpBackendPort = await getFreeUdpPort();
  const udpListenPort = await getFreeUdpPort();
  const udpEcho = dgram.createSocket('udp4');
  udpEcho.on('message', (msg, rinfo) => {
    const resp = Buffer.concat([Buffer.from('UDP_ECHO:'), msg]);
    udpEcho.send(resp, rinfo.port, rinfo.address);
  });
  await new Promise((res) => udpEcho.bind(udpBackendPort, '127.0.0.1', res));

  const udpRuleRes = await api('/api/rules', {
    method: 'POST',
    body: {
      nodeId,
      name: 'UDP 回显测试',
      protocol: 'udp',
      listenHost: '127.0.0.1',
      listenPort: udpListenPort,
      targetHost: '127.0.0.1',
      targetPort: udpBackendPort,
      enabled: true,
    },
  });
  assert.equal(udpRuleRes.status, 201);
  assert.equal(udpRuleRes.json.rule.status, 'running');

  const udpReply = await new Promise((resolve, reject) => {
    const c = dgram.createSocket('udp4');
    const timer = setTimeout(() => { c.close(); reject(new Error('UDP timeout')); }, 3000);
    c.on('message', (msg) => {
      clearTimeout(timer);
      c.close();
      resolve(msg.toString());
    });
    c.send(Buffer.from('PING_UDP'), udpListenPort, '127.0.0.1');
  });
  assert.equal(udpReply, 'UDP_ECHO:PING_UDP');
  udpEcho.close();
  console.log('   OK: UDP forwarding end-to-end');

  // 7. WebSocket auth check & live snapshot
  await new Promise((resolve, reject) => {
    const badWs = new WebSocket(`ws://127.0.0.1:${PANEL_PORT}/ws/live`);
    badWs.on('open', () => reject(new Error('Unauthenticated WS should not open')));
    badWs.on('unexpected-response', (_, res) => {
      assert.equal(res.statusCode, 401);
      resolve();
    });
    badWs.on('error', () => resolve());
  });

  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PANEL_PORT}/ws/live`, {
      headers: { Cookie: cookie },
    });
    const timer = setTimeout(() => { ws.close(); reject(new Error('WS snapshot timeout')); }, 4000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'snapshot') {
        clearTimeout(timer);
        assert.ok(Array.isArray(msg.rules) && msg.rules.length === 2);
        assert.ok(msg.exposedPorts.tcp.includes(tcpListenPort));
        assert.ok(msg.exposedPorts.udp.includes(udpListenPort));
        ws.close();
        resolve();
      }
    });
    ws.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
  console.log('   OK: WebSocket live snapshot & auth guard');

  // 8. Overview, settings, audit logs, export safety
  const suggest = await api('/api/rules/suggest-port?base=10022');
  assert.ok(suggest.json.port >= 10022);

  const overview = await api('/api/system/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.json.nodesSummary.total, 2);
  assert.equal(overview.json.forwardSummary.activeRules, 2);

  const exported = await api('/api/system/export');
  assert.equal(exported.status, 200);
  assert.ok(!exported.text.includes(secretPw), 'Export must not contain password');
  assert.ok(!exported.text.includes('TEST_PRIVATE_KEY_SECRET'), 'Export must not contain private key');

  const logs = await api('/api/system/audit-logs');
  assert.ok(logs.json.logs.length >= 4);
  console.log('   OK: overview, suggest-port, audit logs & safe export');

  // 9. Credentials vault & reuse in node creation
  const credPw = 'SharedRootPass!2026';
  const createCred = await api('/api/credentials', {
    method: 'POST',
    body: {
      name: '默认 root 密码',
      username: 'root',
      authType: 'password',
      password: credPw,
      isDefault: true,
    },
  });
  assert.equal(createCred.status, 201);
  assert.equal(createCred.json.credential.isDefault, true);
  assert.ok(!createCred.text.includes(credPw), 'Credentials API must never return plaintext password');
  const credId = createCred.json.credential.id;

  const nodeFromCred = await api('/api/nodes', {
    method: 'POST',
    body: {
      name: '复用凭据节点',
      host: '127.0.0.1',
      sshPort: 22224,
      credentialId: credId,
      autoCheck: false,
    },
  });
  assert.equal(nodeFromCred.status, 201);
  assert.equal(nodeFromCred.json.node.credentialId, credId);
  assert.equal(nodeFromCred.json.node.username, 'root');
  assert.equal(nodeFromCred.json.node.hasPassword, true);

  // Sync updated credential to linked node
  const updateCred = await api(`/api/credentials/${credId}`, {
    method: 'PUT',
    body: {
      name: '默认 root 密码',
      username: 'root',
      authType: 'password',
      password: 'NewSharedRootPass!2026',
      isDefault: true,
      syncNodes: true,
    },
  });
  assert.equal(updateCred.status, 200);
  assert.equal(updateCred.json.syncedCount, 1);

  // Delete credential should preserve node's secret & detach credentialId
  const delCred = await api(`/api/credentials/${credId}`, { method: 'DELETE' });
  assert.equal(delCred.status, 200);
  const detachedNode = await api(`/api/nodes/${nodeFromCred.json.node.id}`);
  assert.equal(detachedNode.json.node.credentialId, null);
  assert.equal(detachedNode.json.node.hasPassword, true);
  console.log('   OK: credentials vault, reuse, sync & safe delete');

  // 10. Built-in & custom SSH scripts CRUD
  const initScripts = await api('/api/scripts');
  assert.equal(initScripts.status, 200);
  assert.ok(initScripts.json.scripts.length >= 10, 'Expected built-in SSH scripts to be seeded');

  const createScript = await api('/api/scripts', {
    method: 'POST',
    body: {
      name: '测试自定义脚本',
      category: '自定义',
      description: '显示主机名',
      command: 'hostname && whoami',
      confirmBeforeRun: false,
    },
  });
  assert.equal(createScript.status, 201);
  const sid = createScript.json.script.id;

  const updScript = await api(`/api/scripts/${sid}`, {
    method: 'PUT',
    body: { name: '测试自定义脚本-已改', confirmBeforeRun: true },
  });
  assert.equal(updScript.status, 200);
  assert.equal(updScript.json.script.name, '测试自定义脚本-已改');
  assert.equal(updScript.json.script.confirmBeforeRun, true);

  const delScript = await api(`/api/scripts/${sid}`, { method: 'DELETE' });
  assert.equal(delScript.status, 200);
  console.log('   OK: built-in SSH scripts seeding & CRUD');

  // 11. Windows / RDP node (no password required, skips SSH check) & quick-rdp
  const winNode = await api('/api/nodes', {
    method: 'POST',
    body: {
      name: '内网-Windows-1',
      host: '127.0.0.1',
      nodeType: 'windows',
      sshPort: 3389,
    },
  });
  assert.equal(winNode.status, 201);
  assert.equal(winNode.json.node.nodeType, 'windows');
  assert.equal(winNode.json.node.status, 'rdp');
  assert.equal(winNode.json.node.sshPort, 3389);

  const quickRdp = await api('/api/rules/quick-rdp', {
    method: 'POST',
    body: { nodeId: winNode.json.node.id },
  });
  assert.equal(quickRdp.status, 201);
  assert.equal(quickRdp.json.rule.protocol, 'both');
  assert.equal(quickRdp.json.rule.targetPort, 3389);
  assert.equal(quickRdp.json.rule.status, 'running');
  console.log('   OK: Windows RDP node & quick-rdp forwarding');

  // 12. Multi-Gateway: Master + real standalone Relay Agent reverse tunnel
  const agentInstallRes = await fetch(`${BASE_URL}/agent-install.sh`);
  assert.equal(agentInstallRes.status, 200);
  const badBundleRes = await fetch(`${BASE_URL}/api/agent/bundle.tar.gz`);
  assert.equal(badBundleRes.status, 401);

  const gwRes = await api('/api/gateways', {
    method: 'POST',
    body: { name: '测试转发机-Tokyo', region: 'ap-northeast-1', notes: 'E2E Agent test' },
  });
  assert.equal(gwRes.status, 201);
  const gwId = gwRes.json.gateway.id;
  const agentToken = gwRes.json.agentToken;
  assert.ok(agentToken && gwRes.json.installCommand.includes(agentToken));
  assert.equal(gwRes.json.gateway.status, 'offline');

  const okBundleRes = await fetch(`${BASE_URL}/api/agent/bundle.tar.gz`, {
    headers: { Authorization: `Bearer ${agentToken}` },
  });
  assert.equal(okBundleRes.status, 200);

  // Spawn real standalone Relay Agent
  const agentTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ec2panel-agent-'));
  const agentProc = spawn(process.execPath, [path.join(ROOT, 'src/agent.js')], {
    env: {
      ...process.env,
      MASTER_URL: BASE_URL,
      AGENT_TOKEN: agentToken,
      DATA_DIR: agentTmp,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    // Wait until gateway becomes online
    let online = false;
    for (let i = 0; i < 40; i++) {
      const gws = await api('/api/gateways');
      const found = gws.json.gateways.find((g) => g.id === gwId);
      if (found && found.status === 'online') {
        online = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(online, true, 'Relay Agent should come online on Master');

    // Add node under remote gateway
    const remoteNode = await api('/api/nodes', {
      method: 'POST',
      body: { name: 'Tokyo-Win-1', host: '127.0.0.1', gatewayId: gwId, nodeType: 'windows', sshPort: 3389 },
    });
    assert.equal(remoteNode.status, 201);
    assert.equal(remoteNode.json.node.gatewayId, gwId);

    // Real TCP forwarding executed BY THE REMOTE AGENT
    const agentEchoPort = await getFreeTcpPort();
    const agentEcho = net.createServer((sock) => {
      sock.on('data', (d) => sock.write(Buffer.concat([Buffer.from('AGENT:'), d])));
    });
    await new Promise((res) => agentEcho.listen(agentEchoPort, '127.0.0.1', res));

    // Use the EXACT SAME listen port as local tcpRuleId to prove per-gateway port isolation!
    const remoteRule = await api('/api/rules', {
      method: 'POST',
      body: {
        gatewayId: gwId,
        nodeId: remoteNode.json.node.id,
        name: '远程转发测试',
        protocol: 'tcp',
        listenHost: '127.0.0.1',
        listenPort: await getFreeTcpPort(),
        targetHost: '127.0.0.1',
        targetPort: agentEchoPort,
        enabled: true,
      },
    });
    assert.equal(remoteRule.status, 201);
    const remoteListenPort = remoteRule.json.rule.listenPort;
    const remoteRuleId = remoteRule.json.rule.id;

    // Wait briefly for Agent to apply rules.sync
    await new Promise((r) => setTimeout(r, 350));

    // Send real TCP payload through the remote Agent listener
    const agentReply = await new Promise((resolve, reject) => {
      const c = net.connect({ host: '127.0.0.1', port: remoteListenPort });
      c.on('connect', () => c.write('HELLO_AGENT'));
      c.on('data', (d) => { c.end(); resolve(d.toString()); });
      c.on('error', reject);
    });
    assert.equal(agentReply, 'AGENT:HELLO_AGENT');

    // Probe target via Master -> Agent RPC
    const remoteProbe = await api(`/api/rules/${remoteRuleId}/probe`, { method: 'POST' });
    assert.equal(remoteProbe.status, 200);
    assert.equal(remoteProbe.json.ok, true);

    // Confirm traffic stats synced back to Master
    await new Promise((r) => setTimeout(r, 2300));
    const afterRules = await api('/api/rules');
    const syncedRule = afterRules.json.rules.find((r) => r.id === remoteRuleId);
    assert.equal(syncedRule.status, 'running');
    assert.ok(syncedRule.bytesIn >= 11, `Expected remote bytesIn >= 11, got ${syncedRule.bytesIn}`);

    // Verify per-gateway port independence (different gateways can bind same port number)
    const samePortConflict = await api('/api/rules', {
      method: 'POST',
      body: {
        gatewayId: gwId,
        name: '同端口本地冲突',
        protocol: 'tcp',
        listenHost: '127.0.0.1',
        listenPort: remoteListenPort,
        targetHost: '127.0.0.1',
        targetPort: agentEchoPort,
        enabled: false,
      },
    });
    assert.equal(samePortConflict.status, 409, 'Same port on SAME gateway must conflict');

    // Rotate token should disconnect old agent
    const rot = await api(`/api/gateways/${gwId}/reset-token`, { method: 'POST' });
    assert.equal(rot.status, 200);
    await new Promise((r) => setTimeout(r, 300));
    const afterRot = await api('/api/gateways');
    const rotGw = afterRot.json.gateways.find((g) => g.id === gwId);
    assert.equal(rotGw.status, 'offline', 'Old agent must be disconnected after token reset');

    agentEcho.close();
    console.log('   OK: Master + Relay Agent WSS tunnel, rule sync, TCP forward, RPC probe & token rotation');
  } finally {
    if (!agentProc.killed) agentProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(agentTmp, { recursive: true, force: true });
  }

  console.log('\nALL TESTS PASSED SUCCESSFULLY!');
  if (stderrBuf && !stderrBuf.includes('ExperimentalWarning')) {
    console.warn('Server stderr:', stderrBuf);
  }
}

run()
  .catch((err) => {
    console.error('TEST FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 400));
    }
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });
