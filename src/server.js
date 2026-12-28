'use strict';

const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { WebSocketServer } = require('ws');
const { HOST, PORT, ROOT_DIR } = require('./config');
const { initDb, getDb, logAudit } = require('./services/db');
const { getSessionFromRequest, getClientIp } = require('./services/auth');
const forwarder = require('./services/forwarder');
const { getHostMetrics } = require('./services/hostInfo');
const { attachWebSSH } = require('./services/ssh');

const authRoutes = require('./routes/auth');
const nodeRoutes = require('./routes/nodes');
const ruleRoutes = require('./routes/rules');
const credentialRoutes = require('./routes/credentials');
const scriptRoutes = require('./routes/scripts');
const systemRoutes = require('./routes/system');

initDb();

const app = express();
app.disable('x-powered-by');

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '2mb' }));

// Same-origin check for browser state-changing requests
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== req.headers.host) {
        return res.status(403).json({ error: '跨域请求被拒绝' });
      }
    } catch {
      return res.status(403).json({ error: '无效的请求来源' });
    }
  }
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: Date.now() });
});

app.use('/api/auth', authRoutes);
app.use('/api/nodes', nodeRoutes);
app.use('/api/rules', ruleRoutes);
app.use('/api/credentials', credentialRoutes);
app.use('/api/scripts', scriptRoutes);
app.use('/api/system', systemRoutes);

app.use(express.static(path.join(ROOT_DIR, 'public'), {
  etag: true,
  maxAge: '1h',
}));

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API 接口不存在' });
});

app.use((req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('Unhandled API error:', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: '服务器内部错误' });
});

const server = http.createServer(app);
const liveWss = new WebSocketServer({ noServer: true });
const sshWss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    } catch {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
  }

  const session = getSessionFromRequest(req);
  if (!session) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/ws/live') {
    liveWss.handleUpgrade(req, socket, head, (ws) => {
      liveWss.emit('connection', ws, req, session);
    });
    return;
  }

  const sshMatch = url.pathname.match(/^\/ws\/ssh\/(\d+)$/);
  if (sshMatch) {
    const nodeId = Number(sshMatch[1]);
    const cols = Number(url.searchParams.get('cols')) || 100;
    const rows = Number(url.searchParams.get('rows')) || 30;
    sshWss.handleUpgrade(req, socket, head, (ws) => {
      sshWss.emit('connection', ws, req, session, nodeId, cols, rows);
    });
    return;
  }

  socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
  socket.destroy();
});

function buildLiveSnapshot() {
  const rules = getDb().prepare('SELECT * FROM rules ORDER BY id DESC').all();
  const nodeMap = ruleRoutes.getNodeMap();
  return {
    type: 'snapshot',
    time: Date.now(),
    host: getHostMetrics(),
    forwardSummary: forwarder.getTotalStats(),
    exposedPorts: forwarder.getExposedPortsSummary(),
    rules: rules.map((r) => ruleRoutes.serializeRule(r, nodeMap)),
  };
}

liveWss.on('connection', (ws) => {
  try {
    ws.send(JSON.stringify(buildLiveSnapshot()));
  } catch (_) {}
});

const broadcastTimer = setInterval(() => {
  if (liveWss.clients.size === 0) return;
  let payload;
  try {
    payload = JSON.stringify(buildLiveSnapshot());
  } catch (_) {
    return;
  }
  for (const ws of liveWss.clients) {
    if (ws.readyState === 1) {
      ws.send(payload);
    }
  }
}, 2000);
broadcastTimer.unref();

sshWss.on('connection', (ws, req, session, nodeId, cols, rows) => {
  const node = getDb().prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId);
  if (!node) {
    ws.send(JSON.stringify({ type: 'error', message: '节点不存在' }));
    ws.close(1008, 'Node not found');
    return;
  }

  logAudit('ssh.open', {
    target: `${node.name} (${node.username}@${node.host}:${node.ssh_port})`,
    ip: getClientIp(req),
    username: session.username,
  });

  attachWebSSH(ws, node, { cols, rows });
});

forwarder.startEngine();

server.listen(PORT, HOST, () => {
  console.log(`EC2 端口转发管理面板已启动: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`收到 ${signal}，正在保存流量统计并优雅关闭...`);
  clearInterval(broadcastTimer);
  for (const ws of liveWss.clients) {
    try { ws.close(); } catch (_) {}
  }
  for (const ws of sshWss.clients) {
    try { ws.close(); } catch (_) {}
  }
  await forwarder.stopEngine();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
