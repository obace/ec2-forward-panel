'use strict';

const net = require('node:net');
const dgram = require('node:dgram');
const { getDb, getSetting } = require('./db');
const { UDP_SESSION_TIMEOUT_MS, TRAFFIC_FLUSH_INTERVAL_MS } = require('../config');

function formatListenError(err, port, proto) {
  if (!err) return '未知错误';
  if (err.code === 'EADDRINUSE') return `${proto.toUpperCase()} 端口 ${port} 已被占用`;
  if (err.code === 'EACCES') return `无权限绑定 ${proto.toUpperCase()} 端口 ${port}（1024 以下需 root 或 CAP_NET_BIND_SERVICE）`;
  if (err.code === 'EADDRNOTAVAIL') return `监听地址不可用 (${err.message})`;
  return err.message || String(err);
}

class ForwarderEngine {
  constructor() {
    /** @type {Map<number, any>} ruleId -> runtime state */
    this.runtimes = new Map();
    this.flushTimer = null;
  }

  startEngine() {
    const db = getDb();
    const rules = db.prepare('SELECT * FROM rules WHERE enabled = 1 ORDER BY id ASC').all();
    for (const rule of rules) {
      this.startRule(rule).catch((err) => {
        console.error(`Failed to start rule #${rule.id} (${rule.name}):`, err.message);
      });
    }
    if (!this.flushTimer) {
      this.flushTimer = setInterval(() => this.flushAllStats(), TRAFFIC_FLUSH_INTERVAL_MS);
      this.flushTimer.unref();
    }
  }

  async stopEngine() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    const ids = Array.from(this.runtimes.keys());
    await Promise.all(ids.map((id) => this.stopRule(id, true)));
  }

  getRuntime(ruleId) {
    return this.runtimes.get(Number(ruleId)) || null;
  }

  getStatsForRule(rule) {
    const rt = this.runtimes.get(rule.id);
    if (!rt) {
      return {
        status: rule.enabled ? 'stopped' : 'disabled',
        active_connections: 0,
        bytes_in: Number(rule.bytes_in || 0),
        bytes_out: Number(rule.bytes_out || 0),
        total_connections: Number(rule.total_connections || 0),
        last_error: '',
        started_at: 0,
        protocols_active: [],
      };
    }
    return {
      status: rt.status,
      active_connections: rt.tcpSockets.size + rt.udpSessions.size,
      bytes_in: rt.bytesIn,
      bytes_out: rt.bytesOut,
      total_connections: rt.totalConnections,
      last_error: rt.lastError,
      started_at: rt.startedAt,
      protocols_active: rt.protocolsActive,
    };
  }

  getTotalStats() {
    const rules = getDb().prepare('SELECT id, enabled, bytes_in, bytes_out, total_connections FROM rules').all();
    let activeRules = 0;
    let errorRules = 0;
    let activeConnections = 0;
    let totalBytesIn = 0;
    let totalBytesOut = 0;
    let totalConnections = 0;
    for (const r of rules) {
      const s = this.getStatsForRule(r);
      if (s.status === 'running') activeRules += 1;
      if (s.status === 'error') errorRules += 1;
      activeConnections += s.active_connections;
      totalBytesIn += s.bytes_in;
      totalBytesOut += s.bytes_out;
      totalConnections += s.total_connections;
    }
    return {
      totalRules: rules.length,
      activeRules,
      errorRules,
      activeConnections,
      totalBytesIn,
      totalBytesOut,
      totalConnections,
    };
  }

  getExposedPortsSummary() {
    const rules = getDb()
      .prepare('SELECT id, name, protocol, listen_port, enabled FROM rules WHERE enabled = 1 ORDER BY listen_port ASC')
      .all();
    const tcp = new Set();
    const udp = new Set();
    for (const r of rules) {
      const p = r.protocol.toLowerCase();
      if (p === 'tcp' || p === 'both') tcp.add(Number(r.listen_port));
      if (p === 'udp' || p === 'both') udp.add(Number(r.listen_port));
    }
    return {
      tcp: Array.from(tcp).sort((a, b) => a - b),
      udp: Array.from(udp).sort((a, b) => a - b),
    };
  }

  async startRule(rule) {
    await this.stopRule(rule.id, true);

    const rt = {
      id: rule.id,
      rule,
      status: 'starting',
      lastError: '',
      startedAt: Date.now(),
      tcpServer: null,
      udpServer: null,
      udpCleanupTimer: null,
      tcpSockets: new Set(),
      udpSessions: new Map(),
      bytesIn: Number(rule.bytes_in || 0),
      bytesOut: Number(rule.bytes_out || 0),
      totalConnections: Number(rule.total_connections || 0),
      lastFlushedIn: Number(rule.bytes_in || 0),
      lastFlushedOut: Number(rule.bytes_out || 0),
      lastFlushedConns: Number(rule.total_connections || 0),
      protocolsActive: [],
    };
    this.runtimes.set(rule.id, rt);

    const proto = String(rule.protocol || 'tcp').toLowerCase();
    const wantTcp = proto === 'tcp' || proto === 'both';
    const wantUdp = proto === 'udp' || proto === 'both';
    const errors = [];

    if (wantTcp) {
      try {
        await this._startTcp(rt);
        rt.protocolsActive.push('tcp');
      } catch (err) {
        errors.push(formatListenError(err, rule.listen_port, 'tcp'));
      }
    }

    if (wantUdp) {
      try {
        await this._startUdp(rt);
        rt.protocolsActive.push('udp');
      } catch (err) {
        errors.push(formatListenError(err, rule.listen_port, 'udp'));
      }
    }

    if (errors.length > 0 && rt.protocolsActive.length === 0) {
      rt.status = 'error';
      rt.lastError = errors.join('; ');
      rt.startedAt = 0;
      return { ok: false, error: rt.lastError };
    }

    rt.status = errors.length > 0 ? 'error' : 'running';
    rt.lastError = errors.join('; ');
    return { ok: errors.length === 0, error: rt.lastError };
  }

  _startTcp(rt) {
    const { listen_host: listenHost, listen_port: listenPort, target_host: targetHost, target_port: targetPort } = rt.rule;

    return new Promise((resolve, reject) => {
      const server = net.createServer((clientSock) => {
        rt.totalConnections += 1;
        clientSock.setNoDelay(true);
        clientSock.setKeepAlive(true, 30000);

        const upstreamSock = net.connect({ host: targetHost, port: Number(targetPort) });
        upstreamSock.setNoDelay(true);
        upstreamSock.setKeepAlive(true, 30000);
        upstreamSock.setTimeout(15000);

        const pair = { clientSock, upstreamSock, closed: false };
        rt.tcpSockets.add(pair);

        const cleanup = () => {
          if (pair.closed) return;
          pair.closed = true;
          rt.tcpSockets.delete(pair);
          if (!clientSock.destroyed) clientSock.destroy();
          if (!upstreamSock.destroyed) upstreamSock.destroy();
        };

        upstreamSock.on('connect', () => {
          upstreamSock.setTimeout(0);
        });

        upstreamSock.on('timeout', () => {
          cleanup();
        });

        clientSock.on('data', (chunk) => {
          rt.bytesIn += chunk.length;
          if (!upstreamSock.destroyed) {
            const ok = upstreamSock.write(chunk);
            if (!ok) clientSock.pause();
          }
        });

        upstreamSock.on('drain', () => {
          if (!clientSock.destroyed) clientSock.resume();
        });

        upstreamSock.on('data', (chunk) => {
          rt.bytesOut += chunk.length;
          if (!clientSock.destroyed) {
            const ok = clientSock.write(chunk);
            if (!ok) upstreamSock.pause();
          }
        });

        clientSock.on('drain', () => {
          if (!upstreamSock.destroyed) upstreamSock.resume();
        });

        clientSock.on('end', () => {
          if (!upstreamSock.destroyed) upstreamSock.end();
        });

        upstreamSock.on('end', () => {
          if (!clientSock.destroyed) clientSock.end();
        });

        clientSock.on('error', () => cleanup());
        upstreamSock.on('error', (err) => {
          rt.lastError = `目标连接失败 (${targetHost}:${targetPort}): ${err.code || err.message}`;
          cleanup();
        });
        clientSock.on('close', () => cleanup());
        upstreamSock.on('close', () => cleanup());
      });

      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };

      const onListening = () => {
        server.removeListener('error', onError);
        server.on('error', (err) => {
          rt.lastError = formatListenError(err, listenPort, 'tcp');
        });
        rt.tcpServer = server;
        resolve();
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen({ port: Number(listenPort), host: listenHost || '0.0.0.0', ipv6Only: false });
    });
  }

  _startUdp(rt) {
    const { listen_host: listenHost, listen_port: listenPort, target_host: targetHost, target_port: targetPort } = rt.rule;
    const isListenV6 = String(listenHost || '').includes(':');
    const isTargetV6 = net.isIPv6(targetHost);

    return new Promise((resolve, reject) => {
      const server = dgram.createSocket({ type: isListenV6 ? 'udp6' : 'udp4', reuseAddr: true });

      const onInitError = (err) => {
        try { server.close(); } catch (_) {}
        reject(err);
      };

      server.once('error', onInitError);

      server.on('message', (msg, rinfo) => {
        const key = `${rinfo.address}:${rinfo.port}`;
        rt.bytesIn += msg.length;

        let session = rt.udpSessions.get(key);
        if (!session) {
          const upstream = dgram.createSocket(isTargetV6 ? 'udp6' : 'udp4');
          session = {
            upstream,
            clientAddress: rinfo.address,
            clientPort: rinfo.port,
            lastActive: Date.now(),
          };
          rt.udpSessions.set(key, session);
          rt.totalConnections += 1;

          upstream.on('message', (resp) => {
            session.lastActive = Date.now();
            rt.bytesOut += resp.length;
            server.send(resp, session.clientPort, session.clientAddress, () => {});
          });

          upstream.on('error', (err) => {
            rt.lastError = `UDP 目标错误: ${err.message}`;
            rt.udpSessions.delete(key);
            try { upstream.close(); } catch (_) {}
          });
        }

        session.lastActive = Date.now();
        session.upstream.send(msg, Number(targetPort), targetHost, (err) => {
          if (err) {
            rt.lastError = `UDP 转发失败 (${targetHost}:${targetPort}): ${err.message}`;
          }
        });
      });

      server.bind(Number(listenPort), listenHost || '0.0.0.0', () => {
        server.removeListener('error', onInitError);
        server.on('error', (err) => {
          rt.lastError = formatListenError(err, listenPort, 'udp');
        });
        rt.udpServer = server;

        rt.udpCleanupTimer = setInterval(() => {
          const cutoff = Date.now() - UDP_SESSION_TIMEOUT_MS;
          for (const [key, session] of rt.udpSessions.entries()) {
            if (session.lastActive < cutoff) {
              rt.udpSessions.delete(key);
              try { session.upstream.close(); } catch (_) {}
            }
          }
        }, 15000);
        rt.udpCleanupTimer.unref();

        resolve();
      });
    });
  }

  async stopRule(ruleId, removeRuntime = true) {
    const id = Number(ruleId);
    const rt = this.runtimes.get(id);
    if (!rt) return;

    this.flushRuleStats(rt);

    if (rt.udpCleanupTimer) {
      clearInterval(rt.udpCleanupTimer);
      rt.udpCleanupTimer = null;
    }

    for (const pair of Array.from(rt.tcpSockets)) {
      pair.closed = true;
      try { pair.clientSock.destroy(); } catch (_) {}
      try { pair.upstreamSock.destroy(); } catch (_) {}
    }
    rt.tcpSockets.clear();

    for (const session of rt.udpSessions.values()) {
      try { session.upstream.close(); } catch (_) {}
    }
    rt.udpSessions.clear();

    const closePromises = [];
    if (rt.tcpServer) {
      const srv = rt.tcpServer;
      rt.tcpServer = null;
      closePromises.push(new Promise((res) => srv.close(() => res())));
    }
    if (rt.udpServer) {
      const srv = rt.udpServer;
      rt.udpServer = null;
      closePromises.push(new Promise((res) => {
        try { srv.close(() => res()); } catch (_) { res(); }
      }));
    }
    await Promise.all(closePromises);

    rt.status = 'stopped';
    rt.protocolsActive = [];
    rt.startedAt = 0;

    if (removeRuntime) {
      this.runtimes.delete(id);
    }
  }

  resetRuleTraffic(ruleId) {
    const id = Number(ruleId);
    const rt = this.runtimes.get(id);
    if (rt) {
      rt.bytesIn = 0;
      rt.bytesOut = 0;
      rt.totalConnections = 0;
      rt.lastFlushedIn = 0;
      rt.lastFlushedOut = 0;
      rt.lastFlushedConns = 0;
    }
    getDb()
      .prepare('UPDATE rules SET bytes_in = 0, bytes_out = 0, total_connections = 0, updated_at = ? WHERE id = ?')
      .run(Date.now(), id);
  }

  flushRuleStats(rt) {
    if (
      rt.bytesIn === rt.lastFlushedIn &&
      rt.bytesOut === rt.lastFlushedOut &&
      rt.totalConnections === rt.lastFlushedConns
    ) {
      return;
    }
    try {
      getDb()
        .prepare('UPDATE rules SET bytes_in = ?, bytes_out = ?, total_connections = ? WHERE id = ?')
        .run(rt.bytesIn, rt.bytesOut, rt.totalConnections, rt.id);
      rt.lastFlushedIn = rt.bytesIn;
      rt.lastFlushedOut = rt.bytesOut;
      rt.lastFlushedConns = rt.totalConnections;
    } catch (err) {
      console.error(`Stats flush error for rule #${rt.id}:`, err.message);
    }
  }

  flushAllStats() {
    for (const rt of this.runtimes.values()) {
      this.flushRuleStats(rt);
    }
  }

  suggestFreePort(preferredBase = null) {
    const start = Math.max(1024, Math.min(65000, Number(preferredBase || getSetting('port_range_start', '10000'))));
    const end = Math.max(start + 1, Math.min(65535, Number(getSetting('port_range_end', '60000'))));
    const used = new Set(
      getDb().prepare('SELECT listen_port FROM rules').all().map((r) => Number(r.listen_port))
    );
    for (let port = start; port <= end; port++) {
      if (!used.has(port)) return port;
    }
    return 0;
  }

  testTcpTarget(host, port, timeoutMs = 3500) {
    return new Promise((resolve) => {
      const start = Date.now();
      const sock = net.connect({ host, port: Number(port) });
      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        try { sock.destroy(); } catch (_) {}
        resolve(result);
      };
      sock.setTimeout(timeoutMs);
      sock.on('connect', () => {
        finish({ ok: true, latencyMs: Date.now() - start });
      });
      sock.on('timeout', () => {
        finish({ ok: false, error: '连接超时', latencyMs: Date.now() - start });
      });
      sock.on('error', (err) => {
        finish({ ok: false, error: err.code || err.message, latencyMs: Date.now() - start });
      });
    });
  }
}

module.exports = new ForwarderEngine();
