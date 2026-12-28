'use strict';

const { SESSION_COOKIE, SESSION_TTL_MS, TRUST_PROXY } = require('../config');
const { getDb, pruneAuditLogs } = require('./db');
const { generateToken, hashToken } = require('./crypto');

const MAX_RATE_LIMIT_ENTRIES = 10000;
const loginAttempts = new Map(); // key -> { count, resetAt }

function getClientIp(req) {
  if (TRUST_PROXY) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '';
}

function isHttpsRequest(req) {
  if (req.socket?.encrypted) return true;
  if (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https') return true;
  return false;
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  const pairs = String(cookieHeader).split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordLoginFailure(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    if (loginAttempts.size >= MAX_RATE_LIMIT_ENTRIES) {
      cleanupLoginAttempts(now);
      if (loginAttempts.size >= MAX_RATE_LIMIT_ENTRIES) {
        const oldestKey = loginAttempts.keys().next().value;
        if (oldestKey !== undefined) loginAttempts.delete(oldestKey);
      }
    }
    loginAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function cleanupLoginAttempts(now = Date.now()) {
  for (const [k, v] of loginAttempts.entries()) {
    if (now > v.resetAt) loginAttempts.delete(k);
  }
}

function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

function createSession(userId, req) {
  const token = generateToken(32);
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, ip, user_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 255), now, expiresAt);
  return { token, expiresAt };
}

function setSessionCookie(res, req, token, expiresAt) {
  const maxAge = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsRequest(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
  );
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers?.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const now = Date.now();
  const row = getDb()
    .prepare(
      `SELECT s.token_hash, s.user_id, s.expires_at, u.username
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, now);
  return row || null;
}

function destroySession(tokenHash) {
  if (!tokenHash) return;
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

function destroyAllUserSessions(userId, exceptTokenHash = null) {
  if (exceptTokenHash) {
    getDb()
      .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
      .run(userId, exceptTokenHash);
  } else {
    getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

function requireAuth(req, res, next) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: '未登录或登录已过期' });
  }
  req.user = { id: session.user_id, username: session.username };
  req.sessionHash = session.token_hash;
  next();
}

function cleanupExpiredSessions() {
  try {
    getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  } catch (_) {}
  cleanupLoginAttempts();
  pruneAuditLogs();
}

setInterval(cleanupExpiredSessions, 60 * 60 * 1000).unref();

module.exports = {
  getClientIp,
  isHttpsRequest,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  getSessionFromRequest,
  destroySession,
  destroyAllUserSessions,
  requireAuth,
};
