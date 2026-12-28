'use strict';

const os = require('node:os');
const fs = require('node:fs');

let prevCpuTimes = null;

function sampleCpuPercent() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  if (!prevCpuTimes) {
    prevCpuTimes = { idle, total };
    return null;
  }
  const diffIdle = idle - prevCpuTimes.idle;
  const diffTotal = total - prevCpuTimes.total;
  prevCpuTimes = { idle, total };
  if (diffTotal <= 0) return 0;
  return Math.round(((diffTotal - diffIdle) / diffTotal) * 1000) / 10;
}

function getRootDiskUsage() {
  try {
    const stat = fs.statfsSync('/');
    const total = Number(stat.blocks) * Number(stat.bsize);
    const free = Number(stat.bavail) * Number(stat.bsize);
    const used = Math.max(0, total - free);
    const percent = total > 0 ? Math.round((used / total) * 1000) / 10 : 0;
    return { total, used, free, percent };
  } catch {
    return { total: 0, used: 0, free: 0, percent: 0 };
  }
}

function getLocalIps() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const item of list || []) {
      if (!item.internal && item.family === 'IPv4') {
        ips.push({ iface: name, address: item.address });
      }
    }
  }
  return ips;
}

let cachedPublicIp = { ip: '', fetchedAt: 0 };

function fetchUrlText(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.text() : ''))
      .then((txt) => resolve(txt.trim()))
      .catch(() => resolve(''))
      .finally(() => clearTimeout(timer));
  });
}

async function detectPublicIp(force = false) {
  if (!force && cachedPublicIp.ip && Date.now() - cachedPublicIp.fetchedAt < 10 * 60 * 1000) {
    return cachedPublicIp.ip;
  }
  // Try AWS EC2 IMDSv2 first (fast on EC2, fails fast elsewhere)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1000);
    const tokenRes = await fetch('http://169.254.169.254/latest/api/token', {
      method: 'PUT',
      headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '60' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (tokenRes.ok) {
      const token = await tokenRes.text();
      const ipCtrl = new AbortController();
      const ipTimer = setTimeout(() => ipCtrl.abort(), 1000);
      const ipRes = await fetch('http://169.254.169.254/latest/meta-data/public-ipv4', {
        headers: { 'X-aws-ec2-metadata-token': token },
        signal: ipCtrl.signal,
      }).finally(() => clearTimeout(ipTimer));
      if (ipRes.ok) {
        const ip = (await ipRes.text()).trim();
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
          cachedPublicIp = { ip, fetchedAt: Date.now() };
          return ip;
        }
      }
    }
  } catch (_) {}

  // Fallback public IP echo services
  const candidates = ['https://checkip.amazonaws.com', 'https://api.ipify.org'];
  for (const url of candidates) {
    const ip = await fetchUrlText(url, 2000);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
      cachedPublicIp = { ip, fetchedAt: Date.now() };
      return ip;
    }
  }
  return cachedPublicIp.ip || '';
}

function getHostMetrics() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0;
  const cpuPercent = sampleCpuPercent();
  const load = os.loadavg().map((n) => Math.round(n * 100) / 100);
  const disk = getRootDiskUsage();

  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    cpus: os.cpus().length,
    cpuPercent: cpuPercent !== null ? cpuPercent : Math.min(100, Math.round((load[0] / Math.max(1, os.cpus().length)) * 1000) / 10),
    loadAvg: load,
    mem: { total: totalMem, used: usedMem, free: freeMem, percent: memPercent },
    disk,
    uptimeSec: Math.floor(os.uptime()),
    nodeVersion: process.version,
    localIps: getLocalIps(),
  };
}

// Prime CPU baseline
sampleCpuPercent();

module.exports = {
  getHostMetrics,
  detectPublicIp,
};
