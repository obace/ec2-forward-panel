(() => {
  'use strict';

  const GAUGE_CIRC = 2 * Math.PI * 41; // r=41

  const state = {
    user: null,
    activeTab: 'overview',
    publicHost: '',
    masterUrl: '',
    panelPort: 8899,
    settings: {},
    host: null,
    gateways: [],
    gatewaysSummary: { total: 0, online: 0, offline: 0 },
    nodes: [],
    rules: [],
    credentials: [],
    scripts: [],
    exposedPorts: { tcp: [], udp: [], byGateway: [] },
    forwardSummary: { totalRules: 0, activeRules: 0, errorRules: 0, activeConnections: 0, totalBytesIn: 0, totalBytesOut: 0, totalConnections: 0 },
    liveWs: null,
    sshWs: null,
    term: null,
    fitAddon: null,
    sshNodeId: null,
    scanNodeId: null,
    nodeType: 'linux',
    nodeTypeFilter: '',
    nodeAuthType: 'password',
    credAuthType: 'password',
    confirmCallback: null,
    pointerDownInRules: false,
  };

  const TAB_META = {
    overview: ['概览总览', '总控面板 · 多转发机实时拓扑与全网转发汇总'],
    gateways: ['转发机', '管理中转入口节点（Relay Agent），支持跨区与多级流量转发'],
    nodes: ['目标节点', '统一管理公网 / 内网目标主机，支持 Linux (:22) 与 Windows (:3389)'],
    rules: ['端口转发', '各转发机独立 TCP/UDP 转发引擎，同端口跨机互不冲突'],
    credentials: ['凭据库', '加密保存可复用的 root 密码 / PEM 私钥，全局节点一键复用'],
    scripts: ['快捷脚本', '管理 FinalShell 风格内置与自定义 Web SSH 快捷命令'],
    logs: ['操作日志', '登录、转发机上线、节点变更、端口转发与终端访问记录'],
    settings: ['系统设置', '面板地址、端口范围、账号安全与会话管理'],
  };

  const ACTION_LABELS = {
    'auth.login': '登录成功',
    'auth.login_failed': '登录失败',
    'auth.logout': '退出登录',
    'auth.password_updated': '修改账号密码',
    'auth.revoke_other_sessions': '注销其他会话',
    'gateway.create': '添加转发机',
    'gateway.update': '更新转发机',
    'gateway.delete': '删除转发机',
    'gateway.reset_token': '重置配对 Token',
    'gateway.online': '转发机上线',
    'node.create': '添加节点',
    'node.update': '更新节点',
    'node.delete': '删除节点',
    'node.scan_ports': '扫描端口',
    'rule.create': '新建转发',
    'rule.quick_ssh': '一键转发 SSH',
    'rule.quick_rdp': '一键转发 RDP',
    'rule.update': '更新转发',
    'rule.start': '启动转发',
    'rule.stop': '停止转发',
    'rule.restart': '重启转发',
    'rule.reset_traffic': '清零流量',
    'rule.batch_start': '批量启动',
    'rule.batch_stop': '批量停止',
    'rule.delete': '删除转发',
    'system.settings_updated': '更新系统设置',
    'credential.create': '新增凭据模板',
    'credential.update': '更新凭据模板',
    'credential.set_default': '设为默认凭据',
    'credential.delete': '删除凭据模板',
    'script.create': '新增快捷脚本',
    'script.update': '更新快捷脚本',
    'script.delete': '删除快捷脚本',
    'ssh.open': '打开 Web SSH',
  };

  const ICONS = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    probe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
    term: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    scan: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
    winLogo: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.5l7.5-1.1v7.2H3V5.5zm0 13l7.5 1.1v-7.1H3v6zm8.4 1.2L21 21v-8.5h-9.6v7.2zm0-15.4v7.3H21V3l-9.6 1.3z"/></svg>',
    linuxLogo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    rdp: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    key: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  };

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function truncate(str, maxLen = 16) {
    const s = String(str ?? '');
    return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
    let v = n;
    let i = -1;
    do { v /= 1024; i += 1; } while (v >= 1024 && i < units.length - 1);
    return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
  }

  function formatUptime(sec) {
    const s = Math.floor(Number(sec || 0));
    if (s <= 0) return '-';
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}天 ${h}小时`;
    if (h > 0) return `${h}小时 ${m}分`;
    return `${m}分钟`;
  }

  function formatTime(ts) {
    if (!ts) return '-';
    const d = new Date(Number(ts));
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function barClass(pct) {
    if (pct >= 85) return 'progress-bar danger';
    if (pct >= 65) return 'progress-bar warn';
    return 'progress-bar';
  }

  function setGauge(ringId, pctId, pct) {
    const v = Math.max(0, Math.min(100, Number(pct || 0)));
    const ring = $(ringId);
    const label = $(pctId);
    if (!ring || !label) return;
    ring.style.strokeDasharray = String(GAUGE_CIRC);
    ring.style.strokeDashoffset = String(GAUGE_CIRC * (1 - v / 100));
    ring.setAttribute('class', `gauge-value ${v >= 85 ? 'danger' : v >= 65 ? 'warn' : 'ok'}`);
    label.textContent = `${v}%`;
  }

  function toast(message, type = 'info', duration = 3200) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    $('toast-container').appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity 0.22s, transform 0.22s';
      setTimeout(() => el.remove(), 240);
    }, duration);
  }

  async function copyText(text, label = '已复制到剪贴板') {
    try {
      await navigator.clipboard.writeText(text);
      toast(label, 'success');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(label, 'success');
    }
  }

  async function api(url, options = {}) {
    const opts = {
      method: options.method || 'GET',
      headers: { ...(options.headers || {}) },
      credentials: 'same-origin',
    };
    if (options.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, opts);
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (res.status === 401 && !url.startsWith('/api/auth/')) {
      showLogin();
      throw new Error(data.error || '请重新登录');
    }
    if (!res.ok) {
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  function openModal(id) {
    const el = $(id);
    resetPasswordVisibility(el);
    el.classList.remove('hidden');
  }
  function closeModal(id) {
    const el = $(id);
    el.classList.add('hidden');
    resetPasswordVisibility(el);
  }

  function resetPasswordVisibility(scope) {
    if (!scope) return;
    scope.querySelectorAll('.pw-field-wrap').forEach((wrap) => {
      const inp = wrap.querySelector('input');
      const btn = wrap.querySelector('.pw-toggle-btn');
      if (inp && inp.type === 'text' && inp.dataset.pwEnhanced === '1') {
        inp.type = 'password';
      }
      if (btn) {
        btn.innerHTML = ICONS.eye;
        btn.classList.remove('is-visible');
        btn.title = '显示密码';
        btn.setAttribute('aria-label', '显示密码');
      }
    });
  }

  function enhancePasswordInputs() {
    document.querySelectorAll('input[type="password"]').forEach((inp) => {
      if (inp.dataset.pwEnhanced === '1') return;
      inp.dataset.pwEnhanced = '1';
      const wrap = document.createElement('div');
      wrap.className = 'pw-field-wrap';
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pw-toggle-btn';
      btn.innerHTML = ICONS.eye;
      btn.title = '显示密码';
      btn.setAttribute('aria-label', '显示密码');
      btn.addEventListener('click', () => {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.innerHTML = show ? ICONS.eyeOff : ICONS.eye;
        btn.classList.toggle('is-visible', show);
        btn.title = show ? '隐藏密码' : '显示密码';
        btn.setAttribute('aria-label', btn.title);
        inp.focus();
      });
      wrap.appendChild(btn);
    });
  }

  function confirmAction(title, message, onOk) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    state.confirmCallback = onOk;
    openModal('confirm-modal');
  }

  function effectivePublicHost() {
    return state.settings.public_host || state.publicHost || window.location.hostname || '<公网IP>';
  }

  function gatewayPublicHost(gwId) {
    const gw = state.gateways.find((g) => g.id === Number(gwId));
    if (gw && gw.publicHost) return gw.publicHost;
    return effectivePublicHost();
  }

  function defaultGatewayId() {
    const remote = state.gateways.find((g) => !g.isLocal);
    if (remote) return remote.id;
    return state.gateways[0]?.id || null;
  }

  // Theme
  function initTheme() {
    const saved = localStorage.getItem('ec2panel_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', saved);
  }
  function toggleTheme() {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('ec2panel_theme', next);
  }

  // Auth Views
  function showLogin() {
    closeLiveWs();
    closeWebSSH();
    $('app-view').classList.add('hidden');
    $('login-view').classList.remove('hidden');
    $('login-password').value = '';
    $('login-error').classList.add('hidden');
  }

  async function showApp(user, hasInitCredFile = false) {
    state.user = user;
    $('current-username').textContent = user.username;
    $('user-avatar').textContent = (user.username || 'A').slice(0, 1).toUpperCase();
    $('pw-username').value = user.username;
    $('init-cred-banner').classList.toggle('hidden', !hasInitCredFile);
    $('login-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');
    await Promise.all([loadOverview(), loadGateways(), loadNodes(), loadRules(), loadCredentials(), loadScripts()]);
    renderTopology();
    connectLiveWs();
  }

  async function checkAuth() {
    let data;
    try {
      data = await api('/api/auth/me');
    } catch {
      showLogin();
      return;
    }
    if (!data || !data.authenticated) {
      showLogin();
      return;
    }
    try {
      await showApp(data.user, data.hasInitCredFile);
    } catch (err) {
      console.error('Failed to render app view:', err);
      toast(`界面加载异常：${err.message}`, 'error', 6000);
    }
  }

  function switchTab(tab) {
    if (!TAB_META[tab]) return;
    state.activeTab = tab;
    document.querySelectorAll('.nav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-pane').forEach((el) => {
      el.classList.toggle('active', el.id === `tab-${tab}`);
    });
    $('page-title').textContent = TAB_META[tab][0];
    $('page-subtitle').textContent = TAB_META[tab][1];
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.add('hidden');

    if (tab === 'logs') loadLogs();
    if (tab === 'gateways') loadGateways();
    if (tab === 'credentials') loadCredentials();
    if (tab === 'scripts') loadScripts();
    if (tab === 'settings') { loadSettings(); loadSessions(); }
    if (tab === 'overview') renderTopology();
  }

  // Loaders
  async function loadOverview() {
    const data = await api('/api/system/overview');
    state.host = data.host;
    state.panelPort = data.panelPort;
    state.publicHost = data.publicHost || '';
    state.masterUrl = data.masterUrl || '';
    state.settings = data.settings || {};
    state.gateways = data.gateways || [];
    state.gatewaysSummary = data.gatewaysSummary || { total: 0, online: 0, offline: 0 };
    state.forwardSummary = data.forwardSummary;
    state.exposedPorts = data.exposedPorts;

    const panelName = state.settings.panel_name || 'RelayGate 流量转发面板';
    $('sidebar-panel-name').textContent = panelName;
    document.title = panelName;
    $('topbar-public-ip').textContent = effectivePublicHost();
    $('nav-gateways-badge').textContent = state.gateways.length;
    renderGatewaySelectOptions();
    renderOverview();
  }

  async function loadGateways() {
    const data = await api('/api/gateways');
    state.gateways = data.gateways || [];
    state.masterUrl = data.masterUrl || state.masterUrl;
    $('nav-gateways-badge').textContent = state.gateways.length;
    renderGatewaySelectOptions();
    renderGateways();
    renderOverviewKpis();
    renderTopology();
  }

  async function loadNodes() {
    const data = await api('/api/nodes');
    state.nodes = data.nodes || [];
    $('nav-nodes-badge').textContent = state.nodes.length;
    renderNodeFilterOptions();
    renderNodes();
    renderOverviewNodes();
    renderOverviewKpis();
    renderTopology();
  }

  async function loadRules() {
    const data = await api('/api/rules');
    state.rules = data.rules || [];
    state.exposedPorts = data.exposedPorts || { tcp: [], udp: [], byGateway: [] };
    $('nav-rules-badge').textContent = state.rules.length;
    renderRules();
    renderSgPorts();
    renderTopology();
  }

  async function loadCredentials() {
    const data = await api('/api/credentials');
    state.credentials = data.credentials || [];
    $('nav-creds-badge').textContent = state.credentials.length;
    renderCredentials();
    renderNodeCredentialOptions();
  }

  async function loadScripts() {
    const data = await api('/api/scripts');
    state.scripts = data.scripts || [];
    $('nav-scripts-badge').textContent = state.scripts.length;
    renderScriptCategoryOptions();
    renderScripts();
    renderDrawerScripts();
  }

  async function loadLogs() {
    const data = await api('/api/system/audit-logs');
    const logs = data.logs || [];
    const tbody = $('logs-tbody');
    if (!logs.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">暂无操作日志</td></tr>';
      return;
    }
    tbody.innerHTML = logs.map((l) => `
      <tr>
        <td class="mono tabular">${esc(formatTime(l.created_at))}</td>
        <td><span class="badge badge-muted">${esc(ACTION_LABELS[l.action] || l.action)}</span></td>
        <td>${esc(l.target || '-')}</td>
        <td class="muted-text">${esc(l.detail || '-')}</td>
        <td class="mono">${esc(l.username || '-')} <span class="muted-inline">${esc(l.ip || '')}</span></td>
      </tr>
    `).join('');
  }

  async function loadSettings() {
    const data = await api('/api/system/settings');
    state.settings = data.settings || {};
    $('set-panel-name').value = state.settings.panel_name || '';
    $('set-public-host').value = state.settings.public_host || '';
    $('set-port-start').value = state.settings.port_range_start || '10000';
    $('set-port-end').value = state.settings.port_range_end || '60000';
  }

  async function loadSessions() {
    const data = await api('/api/auth/sessions');
    const list = data.sessions || [];
    $('sessions-tbody').innerHTML = list.map((s) => `
      <tr>
        <td>${s.current ? '<span class="badge badge-success">当前设备</span>' : '<span class="badge badge-muted">其他设备</span>'}</td>
        <td class="mono">${esc(s.ip || '-')}</td>
        <td class="muted-text" style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(s.userAgent)}">${esc(s.userAgent || '-')}</td>
        <td class="mono tabular">${esc(formatTime(s.createdAt))}</td>
        <td class="mono tabular">${esc(formatTime(s.expiresAt))}</td>
      </tr>
    `).join('');
  }

  // Live WebSocket
  function connectLiveWs() {
    closeLiveWs();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    state.liveWs = ws;

    ws.onopen = () => {
      $('ws-dot').className = 'status-dot online';
      $('ws-label').textContent = '实时同步已连接';
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'snapshot') {
          state.host = msg.host;
          if (msg.gateways) {
            state.gateways = msg.gateways;
            state.gatewaysSummary = msg.gatewaysSummary || state.gatewaysSummary;
            $('nav-gateways-badge').textContent = state.gateways.length;
          }
          state.forwardSummary = msg.forwardSummary;
          state.exposedPorts = msg.exposedPorts;
          state.rules = msg.rules || [];
          $('nav-rules-badge').textContent = state.rules.length;
          renderOverview();
          if (state.activeTab === 'overview') renderTopology();
          if (state.activeTab === 'gateways') renderGateways();
          if (state.activeTab === 'rules' && !state.pointerDownInRules) renderRules();
        }
      } catch (_) {}
    };
    ws.onclose = () => {
      if (state.liveWs !== ws) return;
      $('ws-dot').className = 'status-dot warn';
      $('ws-label').textContent = '连接断开，重连中...';
      setTimeout(() => { if (state.user) connectLiveWs(); }, 3000);
    };
  }

  function closeLiveWs() {
    if (state.liveWs) {
      const ws = state.liveWs;
      state.liveWs = null;
      try { ws.close(); } catch (_) {}
    }
  }

  // Multi-Gateway SVG Topology
  function renderTopology() {
    const box = $('topology-container');
    if (!box) return;

    const remoteGws = state.gateways.filter((g) => !g.isLocal);
    const localGws = state.gateways.filter((g) => g.isLocal);
    // Show remote gateways plus local gateway only if it actually has nodes/rules or there are no remote gateways
    const displayGws = remoteGws.length > 0
      ? [...remoteGws, ...localGws.filter((g) => g.nodeCount > 0 || g.ruleCount > 0)]
      : localGws;

    const pubHost = effectivePublicHost();

    if (!displayGws.length) {
      box.innerHTML = `<div class="topo-empty-hint"><span>总控面板 <code>${esc(pubHost)}</code> · 尚未添加转发机</span><button class="btn btn-primary btn-xs" id="topo-add-gw">+ 添加转发机</button></div>`;
      const b = $('topo-add-gw');
      if (b) b.addEventListener('click', () => openGwModal());
      return;
    }

    // Build flat layout rows grouped by gateway
    const gwSlots = displayGws.map((gw) => {
      const children = state.nodes.filter((n) => Number(n.gatewayId) === Number(gw.id));
      return { gw, children, rows: Math.max(1, children.length) };
    });

    const totalRows = gwSlots.reduce((acc, s) => acc + s.rows, 0);
    const rowH = 66;
    const gapH = 18;
    const padY = 20;
    const svgH = Math.max(200, totalRows * rowH + Math.max(0, gwSlots.length - 1) * gapH + padY * 2);
    const masterCy = svgH / 2;

    const masterX = 16;
    const masterW = 180;
    const gwX = 286;
    const gwW = 216;
    const nodeX = 636;
    const nodeW = 252;
    const svgW = 906;

    const links = [];
    const elements = [];

    let curY = padY;
    for (const slot of gwSlots) {
      const blockH = slot.rows * rowH;
      const gwCy = curY + blockH / 2;
      const gw = slot.gw;
      const gwOnline = gw.status === 'online';

      // Master -> Gateway link
      const mCls = gwOnline ? (gw.activeRuleCount > 0 ? 'active' : 'idle') : 'err';
      links.push(`<path class="topo-link ${mCls}" d="M ${masterX + masterW} ${masterCy} C ${masterX + masterW + 45} ${masterCy}, ${gwX - 45} ${gwCy}, ${gwX} ${gwCy}" />`);

      // Gateway box
      const gDot = gwOnline ? '#10b981' : '#f43f5e';
      const gSub = gw.publicHost || gw.localIp || (gwOnline ? '已连接' : '等待 Agent 接入');
      elements.push(`
        <g class="topo-node" data-action="gw-view-nodes" data-id="${gw.id}">
          <rect class="topo-node-box ${gwOnline ? 'gateway' : ''}" x="${gwX}" y="${gwCy - 29}" width="${gwW}" height="58" rx="11" ${!gwOnline ? 'style="stroke:rgba(244,63,94,0.55)"' : ''} />
          <circle cx="${gwX + 16}" cy="${gwCy - 9}" r="4.5" fill="${gDot}" />
          <text class="topo-title" x="${gwX + 27}" y="${gwCy - 4.5}">${esc(truncate(gw.name, 14))}</text>
          <text class="topo-sub" x="${gwX + 16}" y="${gwCy + 14}">${esc(truncate(gSub, 22))}</text>
          <text class="topo-sub" x="${gwX + gwW - 12}" y="${gwCy + 14}" text-anchor="end">${gw.activeRuleCount} 转发</text>
        </g>
      `);

      // Children private EC2 nodes
      if (slot.children.length === 0) {
        const ny = gwCy;
        links.push(`<path class="topo-link idle" d="M ${gwX + gwW} ${gwCy} L ${nodeX} ${ny}" />`);
        elements.push(`
          <g class="topo-node" data-action="gw-add-node" data-id="${gw.id}">
            <rect class="topo-node-box" x="${nodeX}" y="${ny - 23}" width="${nodeW}" height="46" rx="10" style="stroke-dasharray:4 4;" />
            <text class="topo-sub" x="${nodeX + nodeW / 2}" y="${ny + 4}" text-anchor="middle">+ 点击为该转发机添加目标节点</text>
          </g>
        `);
      } else {
        slot.children.forEach((n, idx) => {
          const ny = curY + idx * rowH + rowH / 2;
          const isWin = n.nodeType === 'windows' || Number(n.sshPort) === 3389;
          const nodeRules = state.rules.filter((r) => r.nodeId === n.id || (Number(r.gatewayId) === Number(gw.id) && r.targetHost === n.host));
          const running = nodeRules.filter((r) => r.status === 'running');
          const linkCls = running.length ? 'active' : (gwOnline ? 'idle' : 'err');

          links.push(`<path class="topo-link ${linkCls}" d="M ${gwX + gwW} ${gwCy} C ${gwX + gwW + 55} ${gwCy}, ${nodeX - 55} ${ny}, ${nodeX} ${ny}" />`);
          if (running.length > 0) {
            const label = running.length === 1 ? `:${running[0].listenPort} → :${running[0].targetPort}` : `${running.length} 转发`;
            const pillW = Math.max(72, label.length * 6.8 + 14);
            const px = nodeX - pillW - 10;
            links.push(`
              <rect class="topo-port-pill" x="${px}" y="${ny - 10}" width="${pillW}" height="20" rx="10" />
              <text class="topo-port-text" x="${px + pillW / 2}" y="${ny + 3.5}" text-anchor="middle">${esc(label)}</text>
            `);
          }

          const dotColor = isWin ? '#38bdf8' : (n.status === 'online' ? '#10b981' : n.status === 'offline' ? '#f43f5e' : '#f59e0b');
          const portTag = isWin ? `RDP :${n.sshPort}` : `SSH :${n.sshPort}`;
          const tagColor = isWin ? '#38bdf8' : '#10b981';
          const clickAction = isWin ? 'node-add-rdp-or-copy' : 'node-ssh';
          elements.push(`
            <g class="topo-node" data-action="${clickAction}" data-id="${n.id}">
              <rect class="topo-node-box" x="${nodeX}" y="${ny - 25}" width="${nodeW}" height="50" rx="10" ${isWin ? 'style="stroke:rgba(56,189,248,0.48)"' : ''} />
              <circle cx="${nodeX + 16}" cy="${ny - 7}" r="4" fill="${dotColor}" />
              <text class="topo-title" x="${nodeX + 26}" y="${ny - 3}">${esc(truncate(n.name, 14))}</text>
              <text class="topo-sub" x="${nodeX + 16}" y="${ny + 14}">${esc(n.host)}</text>
              <text x="${nodeX + nodeW - 12}" y="${ny - 3}" text-anchor="end" fill="${tagColor}" style="font-size:10px;font-weight:700;font-family:ui-monospace,monospace;">${esc(portTag)}</text>
              <text class="topo-sub" x="${nodeX + nodeW - 12}" y="${ny + 14}" text-anchor="end">${nodeRules.length} 规则</text>
            </g>
          `);
        });
      }

      curY += blockH + gapH;
    }

    box.innerHTML = `
      <svg class="topo-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="RelayGate 多转发机拓扑图">
        ${links.join('')}
        <g>
          <rect class="topo-node-box gateway" x="${masterX}" y="${masterCy - 38}" width="${masterW}" height="76" rx="13" />
          <circle cx="${masterX + 18}" cy="${masterCy - 14}" r="4.5" fill="#0ea5e9" />
          <text class="topo-title" x="${masterX + 29}" y="${masterCy - 9.5}">Master 总控</text>
          <text class="topo-sub" x="${masterX + 18}" y="${masterCy + 9}">${esc(truncate(pubHost, 20))}</text>
          <text class="topo-sub" x="${masterX + 18}" y="${masterCy + 25}">${state.gateways.length} 网关 · ${state.nodes.length} 节点</text>
        </g>
        ${elements.join('')}
      </svg>
    `;
  }

  // Rendering Overview
  function renderOverview() {
    renderOverviewKpis();
    renderSgPorts();
    if (state.host) {
      const h = state.host;
      $('gateway-hostname').textContent = h.hostname || '-';
      setGauge('gw-cpu-ring', 'gw-cpu-pct', h.cpuPercent);
      $('gw-cpu').textContent = `${h.cpus} vCPU`;
      setGauge('gw-mem-ring', 'gw-mem-pct', h.mem.percent);
      $('gw-mem').textContent = `${formatBytes(h.mem.used)} / ${formatBytes(h.mem.total)}`;
      setGauge('gw-disk-ring', 'gw-disk-pct', h.disk.percent);
      $('gw-disk').textContent = `${formatBytes(h.disk.used)} / ${formatBytes(h.disk.total)}`;
      $('gw-load').textContent = (h.loadAvg || []).join(' / ');
      $('gw-uptime').textContent = formatUptime(h.uptimeSec);
      $('gw-panel-port').textContent = `${state.panelPort}`;
      $('gw-local-ip').textContent = (h.localIps || []).map((i) => i.address).join(', ') || '-';
    }
  }

  function renderOverviewKpis() {
    const gwTotal = state.gateways.length;
    const gwOnline = state.gateways.filter((g) => g.status === 'online').length;
    $('kpi-gw-online').textContent = gwOnline;
    $('kpi-gw-total').textContent = `/ ${gwTotal}`;
    const winCount = state.nodes.filter((n) => n.nodeType === 'windows' || Number(n.sshPort) === 3389).length;
    const linuxCount = state.nodes.length - winCount;
    $('kpi-nodes-foot').textContent = state.nodes.length
      ? `目标 ${state.nodes.length} 台 (${linuxCount} Linux / ${winCount} Win)`
      : '尚未添加目标节点';

    const fs = state.forwardSummary;
    $('kpi-rules-active').textContent = fs.activeRules;
    $('kpi-rules-total').textContent = `/ ${fs.totalRules}`;
    $('kpi-rules-foot').textContent = fs.errorRules > 0
      ? `${fs.errorRules} 条规则异常或离线`
      : '多转发机 TCP/UDP 引擎';
    $('kpi-active-conns').textContent = fs.activeConnections;
    $('kpi-total-conns').textContent = fs.totalConnections;
    $('kpi-total-traffic').textContent = formatBytes(fs.totalBytesIn + fs.totalBytesOut);
    $('kpi-bytes-in').textContent = formatBytes(fs.totalBytesIn);
    $('kpi-bytes-out').textContent = formatBytes(fs.totalBytesOut);
  }

  function renderSgPorts() {
    const byGw = state.exposedPorts?.byGateway || [];
    const box = $('sg-ports-body');
    if (!byGw.length) {
      box.innerHTML = '<span class="muted-text">暂无启用的转发端口</span>';
      return;
    }
    box.innerHTML = `<div class="sg-gw-list">${byGw.map((g) => `
      <div class="sg-gw-row">
        <div class="sg-gw-meta">
          <span class="badge gw-badge-pill">${esc(g.gatewayName)}</span>
          ${g.publicHost ? `<span class="mono muted-inline">${esc(g.publicHost)}</span>` : ''}
        </div>
        <div class="sg-gw-ports">
          ${g.tcp.length ? `<div class="sg-port-group"><span class="badge badge-primary">TCP</span>${g.tcp.map((p) => `<span class="port-chip">${p}</span>`).join('')}</div>` : ''}
          ${g.udp.length ? `<div class="sg-port-group"><span class="badge badge-warning">UDP</span>${g.udp.map((p) => `<span class="port-chip udp">${p}</span>`).join('')}</div>` : ''}
          <button class="btn btn-xs btn-secondary" data-action="sg-copy-gw" data-id="${g.gatewayId}">复制</button>
        </div>
      </div>
    `).join('')}</div>`;
  }

  function renderOverviewNodes() {
    const el = $('overview-nodes-list');
    if (!state.nodes.length) {
      el.innerHTML = '<div class="empty-state">尚未添加目标节点<br/><button class="btn btn-primary btn-sm" style="margin-top:12px" id="ov-empty-add">+ 立即添加</button></div>';
      const btn = $('ov-empty-add');
      if (btn) btn.addEventListener('click', () => openNodeModal());
      return;
    }
    el.innerHTML = state.nodes.slice(0, 8).map((n) => {
      const isWin = n.nodeType === 'windows' || Number(n.sshPort) === 3389;
      const gwTag = n.gatewayName ? `<span class="badge gw-badge-pill">${esc(n.gatewayName)}</span>` : '';
      if (isWin) {
        return `
          <div class="mini-node-row">
            <div class="mini-node-info">
              <span class="os-icon-box sm windows">${ICONS.winLogo}</span>
              <div>
                <div class="mini-node-name">${esc(n.name)} <span class="badge badge-port-rdp">RDP :${n.sshPort}</span> ${gwTag}</div>
                <div class="mini-node-sub">${esc(n.host)}</div>
              </div>
            </div>
            <div class="row-actions">
              <button class="btn btn-xs btn-rdp" data-action="node-quick-rdp" data-id="${n.id}">RDP</button>
            </div>
          </div>
        `;
      }
      const cpu = n.metrics ? `CPU ${n.metrics.cpuPercent}%` : '未检测';
      return `
        <div class="mini-node-row">
          <div class="mini-node-info">
            <span class="os-icon-box sm linux">${ICONS.linuxLogo}</span>
            <div>
              <div class="mini-node-name">${esc(n.name)} <span class="badge badge-port-ssh">SSH :${n.sshPort}</span> ${gwTag}</div>
              <div class="mini-node-sub">${esc(n.username)}@${esc(n.host)} · ${esc(cpu)}</div>
            </div>
          </div>
          <div class="row-actions">
            <button class="btn btn-xs btn-primary" data-action="node-ssh" data-id="${n.id}">终端</button>
            <button class="btn btn-xs btn-secondary" data-action="node-scan" data-id="${n.id}">扫描</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // Gateways dropdown options
  function renderGatewaySelectOptions() {
    const optsHtml = state.gateways.map((g) => {
      const label = `${g.name}${g.publicHost ? ` (${g.publicHost})` : ''}${g.isLocal ? ' [本机]' : (g.status === 'online' ? ' [在线]' : ' [离线]')}`;
      return `<option value="${g.id}">${esc(label)}</option>`;
    }).join('');

    for (const selId of ['nodes-filter-gw', 'rules-filter-gw']) {
      const el = $(selId);
      if (!el) continue;
      const prev = el.value;
      el.innerHTML = '<option value="">全部转发机</option>' + optsHtml;
      el.value = prev;
    }
    for (const selId of ['node-gateway-id', 'rule-gateway-id']) {
      const el = $(selId);
      if (!el) continue;
      const prev = el.value;
      el.innerHTML = optsHtml;
      if (prev && state.gateways.some((g) => String(g.id) === prev)) {
        el.value = prev;
      } else if (state.gateways.length) {
        el.value = String(defaultGatewayId());
      }
    }
  }

  function renderGateways() {
    const grid = $('gateways-grid');
    if (!grid) return;
    if (!state.gateways.length) {
      grid.innerHTML = '<div class="panel-card empty-state" style="grid-column:1/-1">还没有转发机，点击右上角「+ 添加转发机」获取 Agent 一键安装命令。</div>';
      return;
    }

    grid.innerHTML = state.gateways.map((g) => {
      const online = g.status === 'online';
      const cardCls = g.isLocal ? 'node-card gw-card-local' : (online ? 'node-card gw-card-online' : 'node-card gw-card-offline');
      const statusBadge = g.isLocal
        ? '<span class="badge badge-muted">Master 本机</span>'
        : online
          ? `<span class="badge badge-success"><i class="legend-dot online"></i>Agent 在线</span>`
          : `<span class="badge badge-danger"><i class="legend-dot offline"></i>等待接入 / 离线</span>`;
      const m = g.metrics;
      const metricsHtml = m ? `
        <div class="node-metrics-compact">
          <div class="nm-item">
            <span>CPU (${m.cpus}核)</span>
            <strong>${m.cpuPercent}%</strong>
            <div class="progress"><div class="${barClass(m.cpuPercent)}" style="width:${Math.min(100, m.cpuPercent)}%"></div></div>
          </div>
          <div class="nm-item">
            <span>内存</span>
            <strong>${m.mem.percent}%</strong>
            <div class="progress"><div class="${barClass(m.mem.percent)}" style="width:${Math.min(100, m.mem.percent)}%"></div></div>
          </div>
          <div class="nm-item">
            <span>磁盘</span>
            <strong>${m.disk.percent}%</strong>
            <div class="progress"><div class="${barClass(m.disk.percent)}" style="width:${Math.min(100, m.disk.percent)}%"></div></div>
          </div>
        </div>
      ` : `<div class="windows-card-note"><span>尚未收到 Agent 心跳数据，请在对应公网机执行一键安装命令。</span></div>`;

      const portsHtml = (g.exposedPorts?.tcp?.length || g.exposedPorts?.udp?.length)
        ? `<div class="gw-ports-mini">
            <span class="muted-inline">安全组需放行:</span>
            ${(g.exposedPorts.tcp || []).map((p) => `<span class="port-chip">TCP ${p}</span>`).join('')}
            ${(g.exposedPorts.udp || []).map((p) => `<span class="port-chip udp">UDP ${p}</span>`).join('')}
          </div>`
        : '';

      return `
        <div class="${cardCls}">
          <div class="node-card-head">
            <div>
              <div class="node-title-row">
                <span class="node-name">${esc(g.name)}</span>
                ${statusBadge}
                ${g.region ? `<span class="badge badge-primary">${esc(g.region)}</span>` : ''}
              </div>
              <div class="node-host">
                公网: ${esc(g.publicHost || '未上报')} · 本机: ${esc(g.localIp || '-')}
                ${g.agentVersion ? ` · v${esc(g.agentVersion)}` : ''}
              </div>
              <div class="rule-sub">关联 ${g.nodeCount} 台目标节点 · ${g.activeRuleCount}/${g.ruleCount} 条转发运行中 · 活跃连接 ${g.activeConnections} · ↓${formatBytes(g.bytesIn)} ↑${formatBytes(g.bytesOut)}</div>
            </div>
            <div class="row-actions">
              <button class="icon-btn" title="编辑转发机" data-action="gw-edit" data-id="${g.id}">${ICONS.edit}</button>
              ${g.isLocal ? '' : `<button class="icon-btn danger" title="删除转发机" data-action="gw-delete" data-id="${g.id}">${ICONS.trash}</button>`}
            </div>
          </div>
          ${metricsHtml}
          ${portsHtml}
          <div class="node-actions">
            <button class="btn btn-primary btn-xs" data-action="gw-add-node" data-id="${g.id}">+ 添加目标节点</button>
            <button class="btn btn-secondary btn-xs" data-action="gw-view-nodes" data-id="${g.id}">查看节点 (${g.nodeCount})</button>
            <button class="btn btn-secondary btn-xs" data-action="gw-view-rules" data-id="${g.id}">查看规则 (${g.ruleCount})</button>
            ${g.isLocal ? '' : `<button class="btn btn-secondary btn-xs" data-action="gw-reset-token" data-id="${g.id}">${ICONS.key} 配对/重装命令</button>`}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderNodeFilterOptions() {
    const filterSel = $('rules-filter-node');
    const ruleNodeSel = $('rule-node-id');
    const prevFilter = filterSel.value;
    const prevRule = ruleNodeSel.value;

    filterSel.innerHTML = '<option value="">全部节点</option>' +
      state.nodes.map((n) => `<option value="${n.id}">${esc(n.name)} (${esc(n.host)})</option>`).join('');
    filterSel.value = prevFilter;

    ruleNodeSel.innerHTML = '<option value="">-- 手动填写目标 IP --</option>' +
      state.nodes.map((n) => `<option value="${n.id}">${esc(n.gatewayName ? `[${n.gatewayName}] ` : '')}${esc(n.name)} — ${esc(n.host)}</option>`).join('');
    ruleNodeSel.value = prevRule;
  }

  function renderNodes() {
    const q = $('nodes-search').value.trim().toLowerCase();
    const gwFilter = $('nodes-filter-gw')?.value || '';
    const typeFilter = state.nodeTypeFilter;
    const list = state.nodes.filter((n) => {
      const isWin = n.nodeType === 'windows' || Number(n.sshPort) === 3389;
      if (gwFilter && String(n.gatewayId || '') !== gwFilter) return false;
      if (typeFilter === 'windows' && !isWin) return false;
      if (typeFilter === 'linux' && isWin) return false;
      if (!q) return true;
      return `${n.name} ${n.host} ${n.gatewayName || ''} ${n.tags} ${n.notes} ${n.username} ${isWin ? 'windows rdp 3389' : 'linux ssh 22'}`.toLowerCase().includes(q);
    });

    const grid = $('nodes-grid');
    if (!list.length) {
      grid.innerHTML = '<div class="panel-card empty-state" style="grid-column:1/-1">没有匹配的目标节点，点击「+ 添加目标节点」开始管理你的公网或内网主机。</div>';
      return;
    }

    grid.innerHTML = list.map((n) => {
      const isWin = n.nodeType === 'windows' || Number(n.sshPort) === 3389;
      const gwBadge = n.gatewayName ? `<span class="badge gw-badge-pill">${esc(n.gatewayName)}</span>` : '';
      const tags = (n.tags || '').split(',').map((t) => t.trim()).filter(Boolean)
        .map((t) => `<span class="badge badge-muted">#${esc(t)}</span>`).join('');
      const gwHost = gatewayPublicHost(n.gatewayId);

      if (isWin) {
        const rdpRule = state.rules.find((r) => (r.nodeId === n.id || (Number(r.gatewayId) === Number(n.gatewayId) && r.targetHost === n.host)) && Number(r.targetPort) === Number(n.sshPort || 3389));
        return `
          <div class="node-card is-windows">
            <div class="node-card-head">
              <div class="node-head-left">
                <div class="os-icon-box windows">${ICONS.winLogo}</div>
                <div>
                  <div class="node-title-row">
                    <span class="node-name">${esc(n.name)}</span>
                    <span class="badge badge-port-rdp">RDP :${n.sshPort}</span>
                    ${gwBadge}
                  </div>
                  <div class="node-host">${esc(n.host)} · Windows 远程桌面 · 关联 ${n.ruleCount} 条转发</div>
                  ${tags ? `<div class="node-tags">${tags}</div>` : ''}
                </div>
              </div>
              <div class="row-actions">
                <button class="icon-btn" title="编辑节点" data-action="node-edit" data-id="${n.id}">${ICONS.edit}</button>
                <button class="icon-btn danger" title="删除节点" data-action="node-delete" data-id="${n.id}">${ICONS.trash}</button>
              </div>
            </div>
            <div class="windows-card-note">
              <span>${rdpRule ? `已映射：<strong>${esc(gwHost)}:${rdpRule.listenPort}</strong>` : '免 SSH 检测 · 可一键转发 3389 远程桌面'}</span>
              ${n.notes ? `<span class="muted-inline">${esc(n.notes)}</span>` : ''}
            </div>
            <div class="node-actions">
              <button class="btn btn-rdp btn-xs" data-action="node-quick-rdp" data-id="${n.id}">${ICONS.rdp} ${rdpRule ? '复制 RDP 地址' : '一键转发 RDP'}</button>
              <button class="btn btn-secondary btn-xs" data-action="node-add-rule" data-id="${n.id}">+ 转发</button>
            </div>
          </div>
        `;
      }

      const cardCls = n.status === 'online' ? 'node-card is-linux is-online' : n.status === 'offline' ? 'node-card is-linux is-offline' : 'node-card is-linux';
      const statusBadge = n.status === 'online'
        ? `<span class="badge badge-success tabular"><i class="legend-dot online"></i>在线${n.metrics?.latencyMs != null ? ` ${n.metrics.latencyMs}ms` : ''}</span>`
        : n.status === 'offline'
          ? '<span class="badge badge-danger"><i class="legend-dot offline"></i>离线</span>'
          : '<span class="badge badge-muted">未检测</span>';
      const authBadge = n.credentialName
        ? `<span class="badge badge-primary">模板: ${esc(n.credentialName)}</span>`
        : n.authType === 'key'
          ? '<span class="badge badge-primary">PEM 私钥</span>'
          : '<span class="badge badge-muted">密码认证</span>';

      const m = n.metrics;
      const metricsHtml = m ? `
        <div class="node-metrics-compact">
          <div class="nm-item">
            <span>CPU (${m.cpus}核)</span>
            <strong>${m.cpuPercent}%</strong>
            <div class="progress"><div class="${barClass(m.cpuPercent)}" style="width:${Math.min(100, m.cpuPercent)}%"></div></div>
          </div>
          <div class="nm-item">
            <span>内存</span>
            <strong>${m.mem.percent}%</strong>
            <div class="progress"><div class="${barClass(m.mem.percent)}" style="width:${Math.min(100, m.mem.percent)}%"></div></div>
          </div>
          <div class="nm-item">
            <span>磁盘</span>
            <strong>${m.disk.percent}%</strong>
            <div class="progress"><div class="${barClass(m.disk.percent)}" style="width:${Math.min(100, m.disk.percent)}%"></div></div>
          </div>
        </div>
        <div class="node-meta-line">
          <span>${esc(m.os || m.kernel || 'Linux')}</span>
          <span>运行 ${esc(formatUptime(m.uptimeSec))}</span>
        </div>
      ` : `<div class="node-meta-line"><span>点击右上角刷新检测 SSH 连通性与系统资源</span><span>已关联 ${n.ruleCount} 条规则</span></div>`;

      return `
        <div class="${cardCls}">
          <div class="node-card-head">
            <div class="node-head-left">
              <div class="os-icon-box linux">${ICONS.linuxLogo}</div>
              <div>
                <div class="node-title-row">
                  <span class="node-name">${esc(n.name)}</span>
                  <span class="badge badge-port-ssh">SSH :${n.sshPort}</span>
                  ${gwBadge}
                  ${statusBadge}
                  ${authBadge}
                </div>
                <div class="node-host">${esc(n.username)}@${esc(n.host)} · 关联 ${n.ruleCount} 条转发</div>
                ${tags ? `<div class="node-tags">${tags}</div>` : ''}
              </div>
            </div>
            <div class="row-actions">
              <button class="icon-btn" title="刷新状态" data-action="node-check" data-id="${n.id}">${ICONS.restart}</button>
              <button class="icon-btn" title="编辑节点" data-action="node-edit" data-id="${n.id}">${ICONS.edit}</button>
              <button class="icon-btn danger" title="删除节点" data-action="node-delete" data-id="${n.id}">${ICONS.trash}</button>
            </div>
          </div>
          ${n.lastError && n.status === 'offline' ? `<div class="node-error">${esc(n.lastError)}</div>` : ''}
          ${metricsHtml}
          <div class="node-actions">
            <button class="btn btn-primary btn-xs" data-action="node-ssh" data-id="${n.id}">${ICONS.term} Web SSH</button>
            <button class="btn btn-secondary btn-xs" data-action="node-scan" data-id="${n.id}">${ICONS.scan} 扫描端口</button>
            <button class="btn btn-secondary btn-xs" data-action="node-quick-ssh" data-id="${n.id}">一键转发 SSH</button>
            <button class="btn btn-secondary btn-xs" data-action="node-add-rule" data-id="${n.id}">+ 转发</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderRules() {
    const q = $('rules-search').value.trim().toLowerCase();
    const fGw = $('rules-filter-gw')?.value || '';
    const fNode = $('rules-filter-node').value;
    const fProto = $('rules-filter-proto').value;
    const fStatus = $('rules-filter-status').value;

    const list = state.rules.filter((r) => {
      if (fGw && String(r.gatewayId || '') !== fGw) return false;
      if (fNode && String(r.nodeId || '') !== fNode) return false;
      if (fProto && r.protocol !== fProto) return false;
      if (fStatus && r.status !== fStatus) return false;
      if (q) {
        const hay = `${r.name} ${r.gatewayName || ''} ${r.nodeName || ''} ${r.targetHost} ${r.targetPort} ${r.listenPort} ${r.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const tbody = $('rules-tbody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">暂无匹配的端口转发规则，点击「+ 新建转发」或从节点扫描一键添加。</td></tr>';
      return;
    }

    tbody.innerHTML = list.map((r) => {
      const pubHost = r.gatewayPublicHost || gatewayPublicHost(r.gatewayId);
      const protoBadge = r.protocol === 'udp'
        ? '<span class="badge badge-warning">UDP</span>'
        : r.protocol === 'both'
          ? '<span class="badge badge-primary">TCP+UDP</span>'
          : '<span class="badge badge-primary">TCP</span>';

      const statusBadge = r.status === 'running'
        ? `<span class="badge badge-success"><i class="legend-dot online"></i>运行中</span>`
        : r.status === 'error'
          ? `<span class="badge badge-danger"><i class="legend-dot offline"></i>异常</span>`
          : r.status === 'offline'
            ? `<span class="badge badge-warning">网关离线</span>`
            : `<span class="badge badge-muted">已停用</span>`;

      const listenBindNote = r.listenHost && r.listenHost !== '0.0.0.0' ? ` <span class="muted-inline">(${esc(r.listenHost)})</span>` : '';
      return `
        <tr>
          <td>
            <strong>${esc(r.name)}</strong>
            <div class="rule-sub">
              ${r.gatewayName ? `<span class="badge gw-badge-pill">${esc(r.gatewayName)}</span>` : ''}
              ${r.nodeName ? ` ${esc(r.nodeName)}` : ''}${r.notes ? ` · ${esc(r.notes)}` : ''}
            </div>
          </td>
          <td>${protoBadge}</td>
          <td>
            <div class="rule-route">
              <span class="endpoint-pill pub">${esc(pubHost)}:${r.listenPort}</span>
              <span class="route-arrow">→</span>
              <span class="endpoint-pill">${esc(r.targetHost)}:${r.targetPort}</span>
              ${listenBindNote}
            </div>
          </td>
          <td>
            ${statusBadge}
            <div class="rule-sub tabular">活跃 ${r.activeConnections} · 累计 ${r.totalConnections}</div>
            ${r.lastError ? `<div class="rule-err-inline" title="${esc(r.lastError)}">${esc(r.lastError)}</div>` : ''}
          </td>
          <td class="mono tabular traffic-cell">
            <div class="traffic-in">↓ ${formatBytes(r.bytesIn)}</div>
            <div class="traffic-out">↑ ${formatBytes(r.bytesOut)}</div>
          </td>
          <td>
            <label class="switch">
              <input type="checkbox" data-action="rule-toggle" data-id="${r.id}" ${r.enabled ? 'checked' : ''} />
              <span class="slider"></span>
            </label>
          </td>
          <td class="text-right">
            <div class="row-actions">
              <button class="icon-btn" title="复制连接地址或 SSH 命令" data-action="rule-copy" data-id="${r.id}">${ICONS.copy}</button>
              <button class="icon-btn" title="从所属转发机探测目标端口" data-action="rule-probe" data-id="${r.id}">${ICONS.probe}</button>
              <button class="icon-btn" title="清零流量统计" data-action="rule-reset" data-id="${r.id}">${ICONS.reset}</button>
              <button class="icon-btn" title="重启此规则" data-action="rule-restart" data-id="${r.id}">${ICONS.restart}</button>
              <button class="icon-btn" title="编辑规则" data-action="rule-edit" data-id="${r.id}">${ICONS.edit}</button>
              <button class="icon-btn danger" title="删除规则" data-action="rule-delete" data-id="${r.id}">${ICONS.trash}</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  // Gateway Modals
  function openGwModal(gw = null) {
    $('gw-form').reset();
    $('gw-id').value = gw ? gw.id : '';
    $('gw-modal-title').textContent = gw ? '编辑转发机' : '添加公网转发机';
    $('gw-save-btn').textContent = gw ? '保存修改' : '保存并生成安装命令';
    $('gw-name').value = gw?.name || '';
    $('gw-region').value = gw?.region || '';
    $('gw-public-host').value = gw?.publicHost || '';
    $('gw-notes').value = gw?.notes || '';
    openModal('gw-modal');
  }

  function showAgentInstallModal(gwName, cmd) {
    $('agent-cmd-title').textContent = `接入转发机「${gwName}」`;
    $('agent-cmd-text').textContent = cmd;
    openModal('agent-cmd-modal');
  }

  // Node Modal
  function renderNodeCredentialOptions() {
    const sel = $('node-credential-id');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">-- 手动填写 SSH 凭据 --</option>' +
      state.credentials.map((c) => {
        const typeLabel = c.authType === 'key' ? '私钥' : '密码';
        const def = c.isDefault ? ' [默认]' : '';
        return `<option value="${c.id}">${esc(c.name)} · ${esc(c.username)} (${typeLabel})${def}</option>`;
      }).join('');
    if (prev && state.credentials.some((c) => String(c.id) === prev)) {
      sel.value = prev;
    }
  }

  function applyNodeCredentialUi() {
    const cid = $('node-credential-id').value;
    const cred = state.credentials.find((c) => String(c.id) === cid);
    const linked = Boolean(cred);
    $('node-cred-hint-box').classList.toggle('hidden', !linked);
    $('node-manual-auth-wrap').classList.toggle('hidden', linked);
    if (linked) {
      $('node-username').value = cred.username;
      setNodeAuthType(cred.authType);
      $('node-cred-hint-box').querySelector('span').textContent = `已关联凭据模板「${cred.name}」(${cred.username} / ${cred.authType === 'key' ? '私钥' : '密码'})，无需重复输入。`;
    }
    const isEdit = Boolean($('node-id').value);
    $('node-save-cred-wrap').classList.toggle('hidden', isEdit || linked);
  }

  function setNodeAuthType(type) {
    state.nodeAuthType = type;
    document.querySelectorAll('#node-form .seg-btn[data-auth-type]').forEach((b) => {
      b.classList.toggle('active', b.dataset.authType === type);
    });
    $('node-password-fields').classList.toggle('hidden', type !== 'password');
    $('node-key-fields').classList.toggle('hidden', type !== 'key');
  }

  function setNodeType(type) {
    const t = type === 'windows' ? 'windows' : 'linux';
    state.nodeType = t;
    document.querySelectorAll('#node-type-seg .seg-btn').forEach((b) => {
      const isActive = b.dataset.nodeType === t;
      b.classList.toggle('active', isActive && t === 'linux');
      b.classList.toggle('win-active', isActive && t === 'windows');
    });
    const isWin = t === 'windows';
    $('node-linux-auth-section').classList.toggle('hidden', isWin);
    $('node-windows-hint').classList.toggle('hidden', !isWin);
    $('node-test-btn').classList.toggle('hidden', isWin);
    $('node-port-label').textContent = isWin ? 'RDP 端口' : 'SSH 端口';
    $('node-username').required = !isWin;
    const portInput = $('node-ssh-port');
    if (isWin && (portInput.value === '22' || !portInput.value)) portInput.value = '3389';
    if (!isWin && (portInput.value === '3389' || !portInput.value)) portInput.value = '22';
  }

  function openNodeModal(node = null, prefillGwId = null) {
    if (!node && !state.gateways.length) {
      toast('请先添加至少一台转发机，再添加目标节点', 'warning');
      switchTab('gateways');
      openGwModal();
      return;
    }
    $('node-form').reset();
    $('node-test-result').classList.add('hidden');
    $('node-id').value = node ? node.id : '';
    $('node-modal-title').textContent = node ? '编辑目标节点' : '添加目标节点';
    const isWin = node ? (node.nodeType === 'windows' || Number(node.sshPort) === 3389) : false;
    renderGatewaySelectOptions();
    const targetGw = node?.gatewayId || prefillGwId || Number($('nodes-filter-gw')?.value) || defaultGatewayId();
    $('node-gateway-id').value = String(targetGw);
    $('node-name').value = node?.name || '';
    $('node-tags').value = node?.tags || '';
    $('node-host').value = node?.host || '';
    $('node-ssh-port').value = node?.sshPort || (isWin ? 3389 : 22);
    $('node-username').value = node?.username || (isWin ? 'Administrator' : 'root');
    $('node-notes').value = node?.notes || '';
    $('node-password-hint').textContent = node?.hasPassword ? '（已保存，留空表示不修改）' : '';
    $('node-key-hint').textContent = node?.hasPrivateKey ? '（已保存，留空表示不修改）' : '';
    $('node-save-as-cred').checked = false;
    $('node-save-cred-extra').classList.add('hidden');
    $('node-save-cred-name').value = '';
    $('node-save-cred-default').checked = state.credentials.length === 0;

    renderNodeCredentialOptions();
    if (node) {
      $('node-credential-id').value = node.credentialId ? String(node.credentialId) : '';
      setNodeAuthType(node.authType || 'password');
    } else {
      const defCred = state.credentials.find((c) => c.isDefault);
      $('node-credential-id').value = defCred ? String(defCred.id) : '';
      setNodeAuthType(defCred ? defCred.authType : 'password');
    }
    setNodeType(isWin ? 'windows' : 'linux');
    applyNodeCredentialUi();
    openModal('node-modal');
  }

  function collectNodeFormPayload() {
    const isWin = state.nodeType === 'windows';
    const cid = !isWin && $('node-credential-id').value ? Number($('node-credential-id').value) : null;
    const payload = {
      name: $('node-name').value.trim(),
      tags: $('node-tags').value.trim(),
      host: $('node-host').value.trim(),
      gatewayId: Number($('node-gateway-id').value || defaultGatewayId()),
      nodeType: state.nodeType,
      sshPort: Number($('node-ssh-port').value || (isWin ? 3389 : 22)),
      username: isWin ? ($('node-username').value.trim() || 'Administrator') : $('node-username').value.trim(),
      authType: isWin ? 'password' : state.nodeAuthType,
      credentialId: cid,
      password: $('node-password').value,
      privateKey: $('node-private-key').value,
      passphrase: $('node-passphrase').value,
      notes: $('node-notes').value.trim(),
    };
    if (!isWin && !cid && !$('node-id').value && $('node-save-as-cred').checked) {
      payload.saveAsCredential = true;
      payload.credentialName = $('node-save-cred-name').value.trim();
      payload.credentialIsDefault = $('node-save-cred-default').checked;
    }
    return payload;
  }

  // Credentials Vault
  function renderCredentials() {
    const grid = $('creds-grid');
    if (!grid) return;
    if (!state.credentials.length) {
      grid.innerHTML = '<div class="panel-card empty-state" style="grid-column:1/-1">还没有保存的凭据模板。<br/>点击「+ 新增凭据模板」保存你的 root 账号密码或 .pem 私钥，所有转发机下的节点均可全局复用！</div>';
      return;
    }
    grid.innerHTML = state.credentials.map((c) => `
      <div class="node-card ${c.isDefault ? 'is-online' : ''}">
        <div class="node-card-head">
          <div>
            <div class="node-title-row">
              <span class="node-name">${esc(c.name)}</span>
              ${c.isDefault ? '<span class="badge badge-success">默认凭据</span>' : ''}
              <span class="badge ${c.authType === 'key' ? 'badge-primary' : 'badge-muted'}">${c.authType === 'key' ? 'PEM 私钥' : '密码认证'}</span>
            </div>
            <div class="node-host">用户名: ${esc(c.username)} · 已用于 ${c.usageCount} 台节点</div>
            ${c.notes ? `<div class="rule-sub">${esc(c.notes)}</div>` : ''}
          </div>
          <div class="row-actions">
            <button class="icon-btn" title="编辑" data-action="cred-edit" data-id="${c.id}">${ICONS.edit}</button>
            <button class="icon-btn danger" title="删除" data-action="cred-delete" data-id="${c.id}">${ICONS.trash}</button>
          </div>
        </div>
        <div class="node-actions">
          ${c.isDefault ? '<span class="muted-inline">添加新节点时将自动选用此凭据</span>' : `<button class="btn btn-secondary btn-xs" data-action="cred-default" data-id="${c.id}">设为默认</button>`}
          <button class="btn btn-primary btn-xs" data-action="cred-add-node" data-id="${c.id}">用此凭据添加节点</button>
        </div>
      </div>
    `).join('');
  }

  function setCredAuthType(type) {
    state.credAuthType = type;
    document.querySelectorAll('#cred-auth-seg .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.credAuth === type);
    });
    $('cred-password-fields').classList.toggle('hidden', type !== 'password');
    $('cred-key-fields').classList.toggle('hidden', type !== 'key');
  }

  function openCredModal(cred = null) {
    $('cred-form').reset();
    $('cred-id').value = cred ? cred.id : '';
    $('cred-modal-title').textContent = cred ? '编辑凭据模板' : '新增凭据模板';
    $('cred-name').value = cred?.name || '';
    $('cred-username').value = cred?.username || 'root';
    $('cred-notes').value = cred?.notes || '';
    $('cred-is-default').checked = cred ? Boolean(cred.isDefault) : state.credentials.length === 0;
    $('cred-password-hint').textContent = cred?.hasPassword ? '（已保存，留空表示不修改）' : '';
    $('cred-key-hint').textContent = cred?.hasPrivateKey ? '（已保存，留空表示不修改）' : '';
    $('cred-sync-wrap').classList.toggle('hidden', !cred || cred.usageCount === 0);
    $('cred-sync-nodes').checked = true;
    setCredAuthType(cred?.authType || 'password');
    openModal('cred-modal');
  }

  // Scripts
  function renderScriptCategoryOptions() {
    const sel = $('scripts-filter-cat');
    if (!sel) return;
    const prev = sel.value;
    const cats = Array.from(new Set(state.scripts.map((s) => s.category || '自定义')));
    sel.innerHTML = '<option value="">全部分类</option>' +
      cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    sel.value = prev;
  }

  function renderScripts() {
    const tbody = $('scripts-tbody');
    if (!tbody) return;
    const q = ($('scripts-search')?.value || '').trim().toLowerCase();
    const cat = $('scripts-filter-cat')?.value || '';
    const list = state.scripts.filter((s) => {
      if (cat && s.category !== cat) return false;
      if (q && !`${s.name} ${s.category} ${s.command} ${s.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">没有匹配的快捷脚本</td></tr>';
      return;
    }
    tbody.innerHTML = list.map((s) => `
      <tr>
        <td>
          <strong>${esc(s.name)}</strong>
          ${s.isBuiltin ? ' <span class="badge badge-muted">内置</span>' : ''}
          ${s.description ? `<div class="rule-sub">${esc(s.description)}</div>` : ''}
        </td>
        <td><span class="badge badge-primary">${esc(s.category)}</span></td>
        <td><code class="script-cmd-preview" title="${esc(s.command)}">${esc(s.command.replace(/\n/g, ' ; '))}</code></td>
        <td>${s.confirmBeforeRun ? '<span class="badge badge-warning">二次确认</span>' : '<span class="muted-text">直接发送</span>'}</td>
        <td class="text-right">
          <div class="row-actions">
            <button class="icon-btn" title="复制命令" data-action="script-copy" data-id="${s.id}">${ICONS.copy}</button>
            <button class="icon-btn" title="编辑脚本" data-action="script-edit" data-id="${s.id}">${ICONS.edit}</button>
            <button class="icon-btn danger" title="删除脚本" data-action="script-delete" data-id="${s.id}">${ICONS.trash}</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  function renderDrawerScripts() {
    const box = $('drawer-scripts-list');
    if (!box) return;
    const q = ($('drawer-scripts-search')?.value || '').trim().toLowerCase();
    const list = state.scripts.filter((s) => {
      if (!q) return true;
      return `${s.name} ${s.category} ${s.command} ${s.description}`.toLowerCase().includes(q);
    });
    if (!list.length) {
      box.innerHTML = '<div class="muted-text" style="text-align:center;padding:24px 8px;">暂无匹配脚本</div>';
      return;
    }
    const groups = new Map();
    for (const s of list) {
      const cat = s.category || '自定义';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(s);
    }
    const html = [];
    for (const [cat, items] of groups.entries()) {
      html.push(`<div class="drawer-cat-title">${esc(cat)}</div>`);
      for (const s of items) {
        html.push(`
          <div class="drawer-script-item" data-action="drawer-run-script" data-id="${s.id}" title="${esc(s.command)}">
            <div class="drawer-script-top">
              <span class="drawer-script-name">${esc(s.name)} ${s.confirmBeforeRun ? '<span style="color:#f59e0b;font-size:10px;">●</span>' : ''}</span>
              <span class="drawer-script-actions">
                <button type="button" title="编辑" data-action="script-edit" data-id="${s.id}">✎</button>
                <button type="button" class="del" title="删除" data-action="script-delete" data-id="${s.id}">✕</button>
              </span>
            </div>
            ${s.description ? `<div class="drawer-script-desc">${esc(s.description)}</div>` : `<div class="drawer-script-desc mono">${esc(s.command.replace(/\n/g, ' ; '))}</div>`}
          </div>
        `);
      }
    }
    box.innerHTML = html.join('');
  }

  function openScriptModal(script = null) {
    $('script-form').reset();
    $('script-id').value = script ? script.id : '';
    $('script-modal-title').textContent = script ? '编辑快捷脚本' : '新增快捷脚本';
    $('script-name').value = script?.name || '';
    $('script-category').value = script?.category || '自定义';
    $('script-desc').value = script?.description || '';
    $('script-command').value = script?.command || '';
    $('script-confirm').checked = Boolean(script?.confirmBeforeRun);
    openModal('script-modal');
  }

  function sendScriptToTerminal(script) {
    if (!state.sshWs || state.sshWs.readyState !== 1) {
      return toast('当前 SSH 终端尚未连接', 'warning');
    }
    const autoExec = $('drawer-auto-exec')?.checked !== false;
    const doSend = () => {
      const normalized = String(script.command || '').replace(/\r\n/g, '\n');
      const payload = autoExec ? `${normalized}\n` : normalized;
      state.sshWs.send(JSON.stringify({ type: 'data', data: payload }));
      if (state.term) state.term.focus();
      toast(autoExec ? `已发送并执行：${script.name}` : `已填入命令行：${script.name}`, 'info', 1800);
    };
    if (autoExec && script.confirmBeforeRun) {
      confirmAction('执行确认', `确定在当前 SSH 终端执行「${script.name}」吗？\n\n${script.command}`, doSend);
    } else {
      doSend();
    }
  }

  // Rule Modal
  function updateRulePreview() {
    const gwId = $('rule-gateway-id')?.value;
    const pub = gwId ? gatewayPublicHost(gwId) : effectivePublicHost();
    const lp = $('rule-listen-port').value || '?';
    const th = $('rule-target-host').value || '?';
    const tp = $('rule-target-port').value || '?';
    const proto = $('rule-protocol').value.toUpperCase();
    $('rule-preview').textContent = `${proto}  ·  ${pub}:${lp}  →  ${th}:${tp}`;
  }

  async function suggestFreePort(base = null) {
    const gwId = $('rule-gateway-id')?.value || '';
    const params = new URLSearchParams();
    if (base) params.set('base', String(base));
    if (gwId) params.set('gatewayId', String(gwId));
    const q = params.toString() ? `?${params.toString()}` : '';
    const data = await api(`/api/rules/suggest-port${q}`);
    if (data.port) {
      $('rule-listen-port').value = data.port;
      updateRulePreview();
    }
  }

  async function openRuleModal(rule = null, prefill = null) {
    if (!rule && !state.gateways.length) {
      toast('请先添加至少一台转发机，再创建转发规则', 'warning');
      switchTab('gateways');
      openGwModal();
      return;
    }
    renderGatewaySelectOptions();
    renderNodeFilterOptions();
    $('rule-form').reset();
    $('rule-id').value = rule ? rule.id : '';
    $('rule-modal-title').textContent = rule ? '编辑转发规则' : '新建端口转发';

    const src = rule || prefill || {};
    const gwId = src.gatewayId || Number($('rules-filter-gw')?.value) || defaultGatewayId();
    $('rule-gateway-id').value = String(gwId);
    $('rule-node-id').value = src.nodeId || '';
    $('rule-name').value = src.name || '';
    $('rule-protocol').value = src.protocol || 'tcp';
    $('rule-listen-host').value = src.listenHost || '0.0.0.0';
    $('rule-listen-port').value = src.listenPort || '';
    $('rule-target-host').value = src.targetHost || '';
    $('rule-target-port').value = src.targetPort || '';
    $('rule-notes').value = src.notes || '';
    $('rule-enabled').checked = src.enabled !== undefined ? Boolean(src.enabled) : true;
    updateRulePreview();
    openModal('rule-modal');

    if (!rule && !src.listenPort) {
      await suggestFreePort(prefill?.preferredBase || null);
    }
  }

  // Port Scan Modal
  async function openScanModal(nodeId) {
    const node = state.nodes.find((n) => n.id === Number(nodeId));
    if (!node) return;
    state.scanNodeId = node.id;
    $('scan-modal-title').textContent = `监听端口扫描 — ${node.name}`;
    $('scan-modal-subtitle').textContent = `${node.gatewayName ? `[${node.gatewayName}] ` : ''}${node.username}@${node.host}:${node.sshPort}`;
    $('scan-modal-body').innerHTML = '<div class="empty-state">正在通过转发机 Agent 扫描监听端口...</div>';
    openModal('scan-modal');

    try {
      const data = await api(`/api/nodes/${node.id}/scan-ports`, { method: 'POST' });
      const ports = data.ports || [];
      if (!ports.length) {
        $('scan-modal-body').innerHTML = '<div class="empty-state">未检测到任何监听端口</div>';
        return;
      }
      $('scan-modal-body').innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>协议</th><th>端口</th><th>服务 / 进程</th><th>监听地址</th><th>转发状态</th><th class="text-right">操作</th></tr>
            </thead>
            <tbody>
              ${ports.map((p) => {
                const fwd = p.forwardedRules || [];
                const fwdHtml = fwd.length
                  ? fwd.map((f) => `<span class="badge badge-success">已转发 :${f.listenPort}</span>`).join(' ')
                  : '<span class="muted-text">未转发</span>';
                const localWarn = p.localOnly ? ' <span class="badge badge-warning">仅本机</span>' : '';
                return `
                  <tr>
                    <td><span class="badge ${p.proto === 'udp' ? 'badge-warning' : 'badge-primary'}">${p.proto.toUpperCase()}</span></td>
                    <td class="mono tabular"><strong>${p.port}</strong></td>
                    <td>${esc(p.service || '-')} ${p.process ? `<span class="muted-inline">(${esc(p.process)})</span>` : ''}</td>
                    <td class="mono">${esc(p.bind)}${localWarn}</td>
                    <td>${fwdHtml}</td>
                    <td class="text-right">
                      <button class="btn btn-xs btn-primary" data-action="scan-forward" data-node-id="${node.id}" data-proto="${p.proto}" data-port="${p.port}" data-service="${esc(p.service || p.process || '')}">一键转发</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    } catch (err) {
      $('scan-modal-body').innerHTML = `<div class="node-error">${esc(err.message)}</div>`;
    }
  }

  // Web SSH
  function openWebSSH(nodeId) {
    const node = state.nodes.find((n) => n.id === Number(nodeId));
    if (!node) return;
    closeWebSSH(false);
    state.sshNodeId = node.id;

    $('ssh-title').textContent = `Web SSH — ${node.name} (${node.gatewayName ? `${node.gatewayName} → ` : ''}${node.username}@${node.host}:${node.sshPort})`;
    $('ssh-status-dot').className = 'status-dot warn';
    $('ssh-status-text').textContent = '连接中...';
    const drawer = $('ssh-scripts-drawer');
    const savedCollapsed = localStorage.getItem('ec2panel_ssh_drawer_collapsed') === '1';
    drawer.classList.toggle('collapsed', savedCollapsed);
    renderDrawerScripts();
    openModal('ssh-modal');

    const container = $('terminal-container');
    container.innerHTML = '';

    const term = new window.Terminal({
      cursorBlink: true,
      fontSize: 13.5,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: {
        background: '#070b11',
        foreground: '#e6edf6',
        cursor: '#3b82f6',
        selectionBackground: 'rgba(59, 130, 246, 0.35)',
      },
    });
    const fitAddon = new window.FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    fitAddon.fit();
    term.focus();

    state.term = term;
    state.fitAddon = fitAddon;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/ssh/${node.id}?cols=${term.cols}&rows=${term.rows}`);
    state.sshWs = ws;

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'data') term.write(msg.data);
        else if (msg.type === 'ready') {
          $('ssh-status-dot').className = 'status-dot online';
          $('ssh-status-text').textContent = '已连接';
          term.focus();
        } else if (msg.type === 'status') {
          $('ssh-status-text').textContent = msg.message;
        } else if (msg.type === 'error') {
          $('ssh-status-dot').className = 'status-dot offline';
          $('ssh-status-text').textContent = '连接失败';
          term.writeln(`\r\n\x1b[31m[错误] ${msg.message}\x1b[0m`);
        } else if (msg.type === 'exit') {
          $('ssh-status-dot').className = 'status-dot warn';
          $('ssh-status-text').textContent = '会话已结束';
          term.writeln(`\r\n\x1b[33m[${msg.message}]\x1b[0m`);
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      if (state.sshWs === ws) {
        $('ssh-status-dot').className = 'status-dot offline';
        if ($('ssh-status-text').textContent === '已连接') {
          $('ssh-status-text').textContent = '已断开';
        }
      }
    };

    term.onData((data) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'data', data })); });
    term.onResize(({ cols, rows }) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'resize', cols, rows })); });
  }

  function closeWebSSH(hideModal = true) {
    if (state.sshWs) {
      const ws = state.sshWs;
      state.sshWs = null;
      try { ws.close(); } catch (_) {}
    }
    if (state.term) {
      try { state.term.dispose(); } catch (_) {}
      state.term = null;
      state.fitAddon = null;
    }
    if (hideModal) {
      $('ssh-modal-box').classList.remove('fullscreen');
      closeModal('ssh-modal');
    }
  }

  function bindEvents() {
    window.addEventListener('resize', () => {
      if (state.fitAddon && !$('ssh-modal').classList.contains('hidden')) {
        try { state.fitAddon.fit(); } catch (_) {}
      }
    });

    const rulesTbody = $('rules-tbody');
    rulesTbody.addEventListener('pointerdown', () => { state.pointerDownInRules = true; });
    window.addEventListener('pointerup', () => { state.pointerDownInRules = false; });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ['node-modal', 'rule-modal', 'scan-modal', 'cred-modal', 'script-modal', 'gw-modal', 'agent-cmd-modal', 'confirm-modal'].forEach(closeModal);
      }
    });

    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('login-error');
      errBox.classList.add('hidden');
      const btn = $('login-submit');
      btn.disabled = true;
      const orig = btn.textContent;
      btn.textContent = '登录中...';
      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: { username: $('login-username').value.trim(), password: $('login-password').value },
        });
        await checkAuth();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });

    $('logout-btn').addEventListener('click', async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) {}
      state.user = null;
      showLogin();
    });

    $('theme-toggle').addEventListener('click', toggleTheme);
    document.querySelectorAll('.nav-item').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
    document.querySelectorAll('[data-goto-tab]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.gotoTab)));
    $('menu-toggle').addEventListener('click', () => { $('sidebar').classList.add('open'); $('sidebar-backdrop').classList.remove('hidden'); });
    $('sidebar-close').addEventListener('click', () => { $('sidebar').classList.remove('open'); $('sidebar-backdrop').classList.add('hidden'); });
    $('sidebar-backdrop').addEventListener('click', () => { $('sidebar').classList.remove('open'); $('sidebar-backdrop').classList.add('hidden'); });

    $('public-ip-pill').addEventListener('click', () => copyText(effectivePublicHost(), '总控公网地址已复制'));
    $('topbar-add-gw').addEventListener('click', () => openGwModal());
    $('gws-add-btn').addEventListener('click', () => openGwModal());
    $('topbar-add-node').addEventListener('click', () => openNodeModal());
    $('topbar-add-rule').addEventListener('click', () => openRuleModal());
    $('nodes-add-btn').addEventListener('click', () => openNodeModal());
    $('rules-add-btn').addEventListener('click', () => openRuleModal());

    $('copy-agent-cmd-btn').addEventListener('click', () => {
      copyText($('agent-cmd-text').textContent.trim(), '已复制 Agent 一键安装命令');
    });

    $('copy-sg-ports').addEventListener('click', () => {
      const byGw = state.exposedPorts?.byGateway || [];
      if (!byGw.length) return toast('当前没有启用的转发端口', 'warning');
      const lines = byGw.map((g) => {
        const parts = [];
        if (g.tcp.length) parts.push(`TCP: ${g.tcp.join(', ')}`);
        if (g.udp.length) parts.push(`UDP: ${g.udp.join(', ')}`);
        return `[${g.gatewayName}${g.publicHost ? ` ${g.publicHost}` : ''}] ${parts.join(' | ')}`;
      });
      copyText(lines.join('\n'), '已复制全部转发机安全组放行清单');
    });

    // Gateway form
    $('gw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('gw-id').value;
      const payload = {
        name: $('gw-name').value.trim(),
        region: $('gw-region').value.trim(),
        publicHost: $('gw-public-host').value.trim(),
        notes: $('gw-notes').value.trim(),
      };
      const btn = $('gw-save-btn');
      btn.disabled = true;
      try {
        if (id) {
          await api(`/api/gateways/${id}`, { method: 'PUT', body: payload });
          toast('转发机信息已更新', 'success');
          closeModal('gw-modal');
          await Promise.all([loadGateways(), loadNodes(), loadRules()]);
        } else {
          const res = await api('/api/gateways', { method: 'POST', body: payload });
          closeModal('gw-modal');
          await loadGateways();
          showAgentInstallModal(res.gateway.name, res.installCommand);
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Filters
    $('nodes-search').addEventListener('input', renderNodes);
    $('nodes-filter-gw').addEventListener('change', renderNodes);
    document.querySelectorAll('#nodes-type-filter .fp-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.nodeTypeFilter = btn.dataset.nodeFilter || '';
        document.querySelectorAll('#nodes-type-filter .fp-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderNodes();
      });
    });
    document.querySelectorAll('#node-type-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => setNodeType(btn.dataset.nodeType));
    });
    $('rules-search').addEventListener('input', renderRules);
    $('rules-filter-gw').addEventListener('change', renderRules);
    $('rules-filter-node').addEventListener('change', renderRules);
    $('rules-filter-proto').addEventListener('change', renderRules);
    $('rules-filter-status').addEventListener('change', renderRules);

    const handleCheckAll = async (btn) => {
      btn.disabled = true;
      const prev = btn.textContent;
      btn.textContent = '检测中...';
      try {
        const gwId = $('nodes-filter-gw')?.value ? Number($('nodes-filter-gw').value) : null;
        const data = await api('/api/nodes/check-all', { method: 'POST', body: gwId ? { gatewayId: gwId } : {} });
        state.nodes = data.nodes || [];
        renderNodes();
        renderOverviewNodes();
        renderOverviewKpis();
        renderTopology();
        toast('节点状态已刷新', 'success');
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = prev;
      }
    };
    $('nodes-check-all').addEventListener('click', (e) => handleCheckAll(e.currentTarget));
    $('overview-refresh-nodes').addEventListener('click', (e) => handleCheckAll(e.currentTarget));

    $('rules-start-all').addEventListener('click', () => {
      confirmAction('批量启动转发', '确定要启动全部端口转发规则吗？', async () => {
        const data = await api('/api/rules/batch', { method: 'POST', body: { action: 'start' } });
        state.rules = data.rules || [];
        renderRules();
        renderTopology();
        toast('已批量启动全部规则', 'success');
      });
    });
    $('rules-stop-all').addEventListener('click', () => {
      confirmAction('批量停止转发', '确定要停止全部端口转发规则吗？现有连接会被断开。', async () => {
        const data = await api('/api/rules/batch', { method: 'POST', body: { action: 'stop' } });
        state.rules = data.rules || [];
        renderRules();
        renderTopology();
        toast('已批量停止全部规则', 'success');
      });
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => btn.addEventListener('click', () => closeModal(btn.dataset.closeModal)));
    $('confirm-ok-btn').addEventListener('click', async () => {
      const cb = state.confirmCallback;
      closeModal('confirm-modal');
      if (cb) {
        try { await cb(); } catch (err) { toast(err.message, 'error'); }
      }
    });

    // Node & credential & script forms
    document.querySelectorAll('[data-fill-user]').forEach((chip) => chip.addEventListener('click', () => { $('node-username').value = chip.dataset.fillUser; }));
    document.querySelectorAll('[data-fill-cred-user]').forEach((chip) => chip.addEventListener('click', () => { $('cred-username').value = chip.dataset.fillCredUser; }));
    document.querySelectorAll('#node-form .seg-btn[data-auth-type]').forEach((btn) => btn.addEventListener('click', () => setNodeAuthType(btn.dataset.authType)));
    document.querySelectorAll('#cred-auth-seg .seg-btn').forEach((btn) => btn.addEventListener('click', () => setCredAuthType(btn.dataset.credAuth)));
    $('node-credential-id').addEventListener('change', applyNodeCredentialUi);
    $('node-cred-detach-btn').addEventListener('click', () => { $('node-credential-id').value = ''; applyNodeCredentialUi(); });
    $('node-save-as-cred').addEventListener('change', (e) => $('node-save-cred-extra').classList.toggle('hidden', !e.target.checked));
    $('creds-add-btn').addEventListener('click', () => openCredModal());
    $('node-key-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { $('node-private-key').value = String(reader.result || ''); toast(`已读取私钥文件: ${file.name}`, 'success'); };
      reader.readAsText(file);
    });
    $('cred-key-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { $('cred-private-key').value = String(reader.result || ''); toast(`已读取私钥文件: ${file.name}`, 'success'); };
      reader.readAsText(file);
    });

    $('cred-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('cred-id').value;
      const payload = {
        name: $('cred-name').value.trim(),
        username: $('cred-username').value.trim(),
        authType: state.credAuthType,
        password: $('cred-password').value,
        privateKey: $('cred-private-key').value,
        passphrase: $('cred-passphrase').value,
        notes: $('cred-notes').value.trim(),
        isDefault: $('cred-is-default').checked,
        syncNodes: Boolean(id && $('cred-sync-nodes').checked),
      };
      const btn = $('cred-save-btn');
      btn.disabled = true;
      try {
        if (id) {
          const res = await api(`/api/credentials/${id}`, { method: 'PUT', body: payload });
          toast(res.syncedCount > 0 ? `凭据已更新并同步 ${res.syncedCount} 台节点` : '凭据模板已更新', 'success');
        } else {
          await api('/api/credentials', { method: 'POST', body: payload });
          toast('凭据模板已保存', 'success');
        }
        closeModal('cred-modal');
        await Promise.all([loadCredentials(), loadNodes()]);
      } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
    });

    $('scripts-add-btn').addEventListener('click', () => openScriptModal());
    $('drawer-add-script').addEventListener('click', () => openScriptModal());
    $('scripts-search').addEventListener('input', renderScripts);
    $('scripts-filter-cat').addEventListener('change', renderScripts);
    $('drawer-scripts-search').addEventListener('input', renderDrawerScripts);
    $('script-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('script-id').value;
      const payload = {
        name: $('script-name').value.trim(),
        category: $('script-category').value.trim() || '自定义',
        description: $('script-desc').value.trim(),
        command: $('script-command').value,
        confirmBeforeRun: $('script-confirm').checked,
      };
      const btn = $('script-save-btn');
      btn.disabled = true;
      try {
        if (id) {
          await api(`/api/scripts/${id}`, { method: 'PUT', body: payload });
          toast('脚本已更新', 'success');
        } else {
          await api('/api/scripts', { method: 'POST', body: payload });
          toast('脚本已添加', 'success');
        }
        closeModal('script-modal');
        await loadScripts();
      } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
    });

    $('node-test-btn').addEventListener('click', async () => {
      const id = $('node-id').value;
      const payload = collectNodeFormPayload();
      const box = $('node-test-result');
      box.className = 'test-result';
      box.textContent = '正在测试 SSH 连接...';
      box.classList.remove('hidden');
      try {
        let res;
        if (id && !payload.password && !payload.privateKey && !payload.credentialId) {
          res = await api(`/api/nodes/${id}/check`, { method: 'POST' });
          if (!res.ok) throw new Error(res.error || '连接失败');
        } else {
          res = await api('/api/nodes/test-draft', { method: 'POST', body: payload });
        }
        const m = res.metrics;
        box.className = 'test-result ok';
        box.textContent = `连接成功！延迟 ${m.latencyMs}ms · ${m.os || m.hostname} · CPU ${m.cpus}核 / 内存 ${formatBytes(m.mem.total)}`;
      } catch (err) {
        box.className = 'test-result err';
        box.textContent = `连接失败：${err.message}`;
      }
    });

    $('node-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('node-id').value;
      const payload = collectNodeFormPayload();
      const btn = $('node-save-btn');
      btn.disabled = true;
      btn.textContent = '保存中...';
      try {
        if (id) {
          await api(`/api/nodes/${id}`, { method: 'PUT', body: payload });
          toast('节点已更新', 'success');
        } else {
          const data = await api('/api/nodes', { method: 'POST', body: payload });
          if (data.node.nodeType === 'windows') toast('Windows / RDP 节点已添加', 'success');
          else if (data.node.status === 'online') toast('节点已添加并验证在线', 'success');
          else toast(`节点已保存，但 SSH 检测未通过：${data.node.lastError || '请检查转发机与凭据'}`, 'warning', 5000);
        }
        closeModal('node-modal');
        await Promise.all([loadNodes(), loadCredentials(), loadGateways()]);
      } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; btn.textContent = '保存节点'; }
    });

    $('rule-gateway-id').addEventListener('change', updateRulePreview);
    $('rule-node-id').addEventListener('change', () => {
      const nid = Number($('rule-node-id').value);
      const node = state.nodes.find((n) => n.id === nid);
      if (node) {
        $('rule-gateway-id').value = String(node.gatewayId || defaultGatewayId());
        $('rule-target-host').value = node.host;
        if (!$('rule-name').value) {
          const p = $('rule-target-port').value;
          $('rule-name').value = p ? `${node.name}:${p}` : node.name;
        }
        updateRulePreview();
      }
    });
    ['rule-protocol', 'rule-listen-port', 'rule-target-host', 'rule-target-port'].forEach((id) => {
      $(id).addEventListener('input', updateRulePreview);
      $(id).addEventListener('change', updateRulePreview);
    });
    $('suggest-port-btn').addEventListener('click', () => suggestFreePort());

    $('rule-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('rule-id').value;
      const payload = {
        gatewayId: Number($('rule-gateway-id').value || defaultGatewayId()),
        nodeId: $('rule-node-id').value ? Number($('rule-node-id').value) : null,
        name: $('rule-name').value.trim(),
        protocol: $('rule-protocol').value,
        listenHost: $('rule-listen-host').value.trim() || '0.0.0.0',
        listenPort: Number($('rule-listen-port').value),
        targetHost: $('rule-target-host').value.trim(),
        targetPort: Number($('rule-target-port').value),
        notes: $('rule-notes').value.trim(),
        enabled: $('rule-enabled').checked,
      };
      const btn = $('rule-save-btn');
      btn.disabled = true;
      try {
        const res = id
          ? await api(`/api/rules/${id}`, { method: 'PUT', body: payload })
          : await api('/api/rules', { method: 'POST', body: payload });
        if (res.warning) toast(res.warning, 'warning', 5000);
        else toast(id ? '转发规则已更新' : '转发规则已创建并生效', 'success');
        closeModal('rule-modal');
        await Promise.all([loadRules(), loadNodes(), loadGateways()]);
      } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
    });

    $('scan-rescan-btn').addEventListener('click', () => { if (state.scanNodeId) openScanModal(state.scanNodeId); });
    $('ssh-scripts-toggle').addEventListener('click', () => {
      const collapsed = $('ssh-scripts-drawer').classList.toggle('collapsed');
      localStorage.setItem('ec2panel_ssh_drawer_collapsed', collapsed ? '1' : '0');
      setTimeout(() => { if (state.fitAddon) state.fitAddon.fit(); }, 60);
    });
    $('ssh-close-btn').addEventListener('click', () => closeWebSSH(true));
    $('ssh-reconnect-btn').addEventListener('click', () => { if (state.sshNodeId) openWebSSH(state.sshNodeId); });
    $('ssh-fullscreen-btn').addEventListener('click', () => {
      const isFull = $('ssh-modal-box').classList.toggle('fullscreen');
      $('ssh-fullscreen-btn').textContent = isFull ? '还原' : '全屏';
      setTimeout(() => { if (state.fitAddon) state.fitAddon.fit(); }, 80);
    });

    $('logs-refresh-btn').addEventListener('click', loadLogs);
    $('detect-public-ip-btn').addEventListener('click', async () => {
      try {
        const data = await api('/api/system/detect-public-ip', { method: 'POST' });
        $('set-public-host').value = data.ip;
        toast(`已检测到公网 IP: ${data.ip}`, 'success');
      } catch (err) { toast(err.message, 'error'); }
    });
    $('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/system/settings', {
          method: 'PUT',
          body: {
            panel_name: $('set-panel-name').value.trim(),
            public_host: $('set-public-host').value.trim(),
            port_range_start: $('set-port-start').value,
            port_range_end: $('set-port-end').value,
          },
        });
        toast('系统设置已保存', 'success');
        await loadOverview();
        renderTopology();
      } catch (err) { toast(err.message, 'error'); }
    });
    $('password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newPassword = $('pw-new').value;
      const confirm = $('pw-confirm').value;
      if (newPassword && newPassword !== confirm) return toast('两次输入的新密码不一致', 'error');
      try {
        const data = await api('/api/auth/password', {
          method: 'POST',
          body: { currentPassword: $('pw-current').value, newUsername: $('pw-username').value.trim(), newPassword },
        });
        state.user = data.user;
        $('current-username').textContent = data.user.username;
        $('user-avatar').textContent = (data.user.username || 'A').slice(0, 1).toUpperCase();
        $('pw-current').value = '';
        $('pw-new').value = '';
        $('pw-confirm').value = '';
        if (newPassword) $('init-cred-banner').classList.add('hidden');
        toast('账号安全设置已更新', 'success');
        loadSessions();
      } catch (err) { toast(err.message, 'error'); }
    });
    $('revoke-other-sessions').addEventListener('click', () => {
      confirmAction('注销其他设备', '确定要注销除当前浏览器外的所有登录会话吗？', async () => {
        await api('/api/auth/sessions/others', { method: 'DELETE' });
        toast('已注销其他设备会话', 'success');
        loadSessions();
      });
    });

    // Delegated click handler
    document.body.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.tagName === 'INPUT') return;
      const action = btn.dataset.action;
      const id = Number(btn.dataset.id);

      try {
        if (action === 'gw-edit') {
          const gw = state.gateways.find((g) => g.id === id);
          if (gw) openGwModal(gw);
        } else if (action === 'gw-delete') {
          const gw = state.gateways.find((g) => g.id === id);
          if (!gw) return;
          confirmAction('删除转发机', `确定删除转发机「${gw.name}」吗？其下属目标节点和转发规则会一并删除。`, async () => {
            await api(`/api/gateways/${id}`, { method: 'DELETE' });
            toast('转发机已删除', 'success');
            await Promise.all([loadGateways(), loadNodes(), loadRules()]);
          });
        } else if (action === 'gw-reset-token') {
          const gw = state.gateways.find((g) => g.id === id);
          if (!gw) return;
          confirmAction('生成/重置配对命令', `将为「${gw.name}」生成新的 Agent Token 并断开旧连接，确定继续吗？`, async () => {
            const res = await api(`/api/gateways/${id}/reset-token`, { method: 'POST' });
            await loadGateways();
            showAgentInstallModal(gw.name, res.installCommand);
          });
        } else if (action === 'gw-add-node') {
          openNodeModal(null, id);
        } else if (action === 'gw-view-nodes') {
          $('nodes-filter-gw').value = String(id);
          renderNodes();
          switchTab('nodes');
        } else if (action === 'gw-view-rules') {
          $('rules-filter-gw').value = String(id);
          renderRules();
          switchTab('rules');
        } else if (action === 'sg-copy-gw') {
          const g = (state.exposedPorts?.byGateway || []).find((x) => Number(x.gatewayId) === id);
          if (!g) return;
          const parts = [];
          if (g.tcp.length) parts.push(`TCP: ${g.tcp.join(', ')}`);
          if (g.udp.length) parts.push(`UDP: ${g.udp.join(', ')}`);
          copyText(parts.join('\n'), `已复制「${g.gatewayName}」安全组端口`);
        } else if (action === 'node-check') {
          btn.disabled = true;
          const res = await api(`/api/nodes/${id}/check`, { method: 'POST' });
          toast(res.ok ? '节点在线，指标已更新' : `检测失败：${res.error}`, res.ok ? 'success' : 'error');
          await loadNodes();
        } else if (action === 'node-edit') {
          const node = state.nodes.find((n) => n.id === id);
          if (node) openNodeModal(node);
        } else if (action === 'node-delete') {
          const node = state.nodes.find((n) => n.id === id);
          if (!node) return;
          confirmAction('删除目标节点', `确定删除节点「${node.name}」吗？（已创建的转发规则会保留并转为手动目标）`, async () => {
            await api(`/api/nodes/${id}`, { method: 'DELETE' });
            toast('节点已删除', 'success');
            await Promise.all([loadNodes(), loadRules(), loadGateways()]);
          });
        } else if (action === 'node-ssh') {
          openWebSSH(id);
        } else if (action === 'node-scan') {
          openScanModal(id);
        } else if (action === 'node-quick-ssh') {
          const res = await api('/api/rules/quick-ssh', { method: 'POST', body: { nodeId: id } });
          const pub = res.rule?.gatewayPublicHost || gatewayPublicHost(res.rule?.gatewayId);
          if (res.alreadyExists) {
            toast(`已存在 SSH 转发规则：${pub}:${res.rule.listenPort}`, 'info');
          } else if (res.ok) {
            const cmd = `ssh -p ${res.rule.listenPort} ${res.rule.nodeUsername || 'ubuntu'}@${pub}`;
            copyText(cmd, `已创建 SSH 转发并复制命令: :${res.rule.listenPort}`);
          } else {
            toast(`创建成功但启动异常：${res.error}`, 'warning');
          }
          await Promise.all([loadRules(), loadNodes(), loadGateways()]);
        } else if (action === 'node-quick-rdp' || action === 'node-add-rdp-or-copy') {
          const node = state.nodes.find((n) => n.id === id);
          if (!node) return;
          const existing = state.rules.find((r) => (r.nodeId === id || (Number(r.gatewayId) === Number(node.gatewayId) && r.targetHost === node.host)) && Number(r.targetPort) === Number(node.sshPort || 3389));
          if (existing) {
            const addr = `${existing.gatewayPublicHost || gatewayPublicHost(existing.gatewayId)}:${existing.listenPort}`;
            copyText(addr, `已复制远程桌面地址：${addr}`);
            return;
          }
          const res = await api('/api/rules/quick-rdp', { method: 'POST', body: { nodeId: id } });
          const pub = res.rule?.gatewayPublicHost || gatewayPublicHost(res.rule?.gatewayId);
          if (res.ok) {
            const addr = `${pub}:${res.rule.listenPort}`;
            copyText(addr, `已创建 RDP 转发并复制地址：${addr}`);
          } else {
            toast(`创建成功但启动异常：${res.error}`, 'warning');
          }
          await Promise.all([loadRules(), loadNodes(), loadGateways()]);
        } else if (action === 'node-add-rule') {
          const node = state.nodes.find((n) => n.id === id);
          if (node) openRuleModal(null, { gatewayId: node.gatewayId, nodeId: node.id, targetHost: node.host, name: `${node.name} 转发` });
        } else if (action === 'scan-forward') {
          const nodeId = Number(btn.dataset.nodeId);
          const node = state.nodes.find((n) => n.id === nodeId);
          const port = Number(btn.dataset.port);
          const proto = btn.dataset.proto;
          const svc = btn.dataset.service;
          closeModal('scan-modal');
          openRuleModal(null, {
            gatewayId: node?.gatewayId,
            nodeId,
            targetHost: node?.host || '',
            targetPort: port,
            protocol: proto,
            name: `${node?.name || 'Node'} ${svc || port}`,
            preferredBase: port < 10000 ? 10000 + port : null,
          });
        } else if (action === 'rule-copy') {
          const rule = state.rules.find((r) => r.id === id);
          if (!rule) return;
          const pub = rule.gatewayPublicHost || gatewayPublicHost(rule.gatewayId);
          let text = `${pub}:${rule.listenPort}`;
          if (rule.targetPort === 22 && rule.protocol !== 'udp') {
            text = `ssh -p ${rule.listenPort} ${rule.nodeUsername || 'ubuntu'}@${pub}`;
          } else if ([80, 8080, 3000, 5000, 8000].includes(rule.targetPort) && rule.protocol !== 'udp') {
            text = `http://${pub}:${rule.listenPort}`;
          } else if ([443, 8443].includes(rule.targetPort) && rule.protocol !== 'udp') {
            text = `https://${pub}:${rule.listenPort}`;
          }
          copyText(text, `已复制：${text}`);
        } else if (action === 'rule-probe') {
          const res = await api(`/api/rules/${id}/probe`, { method: 'POST' });
          if (res.note) toast(res.note, 'info');
          else if (res.ok) toast(`目标端口连通正常 (${res.latencyMs}ms)`, 'success');
          else toast(`目标端口不可达：${res.error}`, 'error');
        } else if (action === 'rule-reset') {
          await api(`/api/rules/${id}/reset-traffic`, { method: 'POST' });
          toast('流量统计已清零', 'success');
          await loadRules();
        } else if (action === 'rule-restart') {
          const res = await api(`/api/rules/${id}/restart`, { method: 'POST' });
          toast(res.warning ? res.warning : '规则已重启', res.warning ? 'warning' : 'success');
          await loadRules();
        } else if (action === 'rule-edit') {
          const rule = state.rules.find((r) => r.id === id);
          if (rule) openRuleModal(rule);
        } else if (action === 'rule-delete') {
          const rule = state.rules.find((r) => r.id === id);
          if (!rule) return;
          confirmAction('删除转发规则', `确定删除「${rule.name}」(:${rule.listenPort} → ${rule.targetHost}:${rule.targetPort}) 吗？`, async () => {
            await api(`/api/rules/${id}`, { method: 'DELETE' });
            toast('规则已删除', 'success');
            await Promise.all([loadRules(), loadNodes(), loadGateways()]);
          });
        } else if (action === 'cred-edit') {
          const cred = state.credentials.find((c) => c.id === id);
          if (cred) openCredModal(cred);
        } else if (action === 'cred-default') {
          await api(`/api/credentials/${id}/set-default`, { method: 'POST' });
          toast('已设为默认凭据模板', 'success');
          await loadCredentials();
        } else if (action === 'cred-add-node') {
          openNodeModal(null);
          $('node-credential-id').value = String(id);
          applyNodeCredentialUi();
        } else if (action === 'cred-delete') {
          const cred = state.credentials.find((c) => c.id === id);
          if (!cred) return;
          confirmAction('删除凭据模板', `确定删除凭据模板「${cred.name}」吗？（已创建的节点会保留原有凭据，不受影响）`, async () => {
            await api(`/api/credentials/${id}`, { method: 'DELETE' });
            toast('凭据模板已删除', 'success');
            await Promise.all([loadCredentials(), loadNodes()]);
          });
        } else if (action === 'script-copy') {
          const s = state.scripts.find((x) => x.id === id);
          if (s) copyText(s.command, `已复制脚本命令：${s.name}`);
        } else if (action === 'script-edit') {
          const s = state.scripts.find((x) => x.id === id);
          if (s) openScriptModal(s);
        } else if (action === 'script-delete') {
          const s = state.scripts.find((x) => x.id === id);
          if (!s) return;
          confirmAction('删除快捷脚本', `确定删除脚本「${s.name}」吗？`, async () => {
            await api(`/api/scripts/${id}`, { method: 'DELETE' });
            toast('脚本已删除', 'success');
            await loadScripts();
          });
        } else if (action === 'drawer-run-script') {
          const s = state.scripts.find((x) => x.id === id);
          if (s) sendScriptToTerminal(s);
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        if (btn && btn.tagName === 'BUTTON') btn.disabled = false;
      }
    });

    document.body.addEventListener('change', async (e) => {
      const inp = e.target;
      if (inp.dataset.action === 'rule-toggle') {
        const id = Number(inp.dataset.id);
        try {
          const res = await api(`/api/rules/${id}/toggle`, { method: 'POST', body: { enabled: inp.checked } });
          if (res.warning) toast(res.warning, 'warning', 4500);
          else toast(inp.checked ? '转发已启动' : '转发已停止', 'success');
          await loadRules();
        } catch (err) {
          inp.checked = !inp.checked;
          toast(err.message, 'error');
        }
      }
    });
  }

  initTheme();
  enhancePasswordInputs();
  bindEvents();
  checkAuth();
})();
