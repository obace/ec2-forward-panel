<div align="center">
  <img src="public/logo.svg" width="88" height="88" alt="RelayGate Logo" />
  <h1>RelayGate</h1>
  <p><strong>轻量级多节点 TCP / UDP 流量转发与远程主机管理面板</strong></p>
  <p>支持 <strong>Master 总控 + Relay Agent 多转发机</strong> 架构，统一管理公网中转、跨区加速、多级转发、内网穿透、Linux SSH (:22) 与 Windows RDP (:3389)。</p>
</div>

---

## 🎯 适用场景

- **公网流量中转 / 跨区加速**：在优质线路入口机部署转发规则，将 TCP / UDP 流量中继到任意公网 IP 或域名（支持多级中转）。
- **多云 / 多机房统一管理**：一台总控面板（绑定域名 + 自动 HTTPS）同时管理多台分布在不同区域、不同云厂商的公网转发机。
- **内网穿透与跳板管理**：通过 1 台公网入口机统一转发并管理其所在局域网/内网里的 Linux (`:22`) 与 Windows (`:3389`) 主机。
- **通用端口转发**：游戏联机、远程桌面、数据库、Web 服务、SSH 等任意 TCP / UDP 流量转发与实时流量统计。

---

## ✨ 核心功能

- **Master + Relay Agent 多转发机架构**
  - Agent **主动反向连接总控（WSS 加密长连接 + Bearer Token 鉴权）**，转发机**无需开放任何管理端口**。
  - 转发规则本地缓存，**即使总控重启或维护，业务转发与远程连接依然持续在线不掉线**。
  - 不同转发机的监听端口相互独立（每台都可以同时转发 `13389` / `10022` 等同端口号）。
- **内置 TCP / UDP 转发引擎**
  - 无需改动系统 `iptables`，支持 `TCP`、`UDP`、`TCP+UDP` 热添加、启停、编辑、重启、端口冲突检测、自动推荐空闲端口与目标端口连通性探测。
  - 支持任意 **IPv4、IPv6 或域名** 作为转发目标，不限定内网。
  - 实时统计活跃连接数、累计连接数与入站/出站流量，一键清零。
- **可视化三层实时拓扑**
  - 概览页动态 SVG 展示 `Master 总控 → 各转发机 → 目标主机` 链路与运行状态，搭配本机 CPU / 内存 / 磁盘圆环仪表盘及**按转发机分组的防火墙 / 安全组放行端口清单**。
- **Linux (:22) / Windows (:3389) 目标节点管理**
  - **Linux · SSH**：在线状态与延迟、CPU/内存/磁盘监控、**一键扫描监听端口**、**一键转发 SSH**。
  - **Windows · RDP**：免 SSH 密码、免 SSH 检测，**一键转发 RDP (`TCP+UDP → :3389`)** 并复制连接地址。
- **全局共享凭据库（AES-256-GCM 加密）**
  - 保存通用的 `root` / `ubuntu` 密码或 `.pem` 私钥模板并设为默认，新增节点无需重复输入，支持一键批量同步更新关联节点。
- **FinalShell 风格 Web SSH 快捷脚本**
  - 内置本地托管 `xterm.js` 终端 + 可折叠「快捷命令」面板，预置 10 个常用运维脚本（系统信息、监听端口、Top 进程、BBR、Docker 等），支持自定义多行脚本、自动回车/仅填入切换与高危命令二次确认。
- **安全与细节**
  - 支持一键安装 **Caddy 自动申请/续期 HTTPS 证书**（隐藏内部面板端口）。
  - 深色 / 浅色双主题、全表单密码显隐小眼睛切换、`scrypt` 加盐管理员密码、登录限速、活跃会话管理、审计日志、无敏感凭据配置导出。

---

## 🚀 一键部署

支持 **Debian / Ubuntu / Amazon Linux 2 & 2023 / CentOS / RHEL / Rocky / AlmaLinux**。

### 1. 部署总控面板 Master（推荐绑定域名 + 自动 HTTPS）

提前把域名（如 `panel.example.com`）A 记录解析到总控机器公网 IP，并在防火墙/安全组放行 `TCP 80 & 443`：

```bash
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo env DOMAIN=panel.example.com bash
```

> 自动安装 **Node.js 22 + Caddy**，自动申请/续期 SSL 证书，并将面板绑定到 `127.0.0.1` 仅通过 HTTPS 对外访问；安装完成后自动输出访问地址、**随机账号与随机密码**。

暂不绑定域名、直接用 IP + 端口部署：

```bash
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo bash
```

（可选自定义端口：`sudo env PORT=9000 bash`；重复执行同一命令会自动**无损升级代码**，保留全部原有数据与账号。）

### 2. 接入更多公网转发机（Relay Agent）

登录总控面板 → **「转发机」→「+ 添加转发机」**，将面板生成的专属一键命令复制到对应转发机执行即可自动上线：

```bash
curl -fsSL https://panel.example.com/agent-install.sh | sudo env MASTER_URL="https://panel.example.com" AGENT_TOKEN="<token>" bash
```

---

## 🛠️ 本地开发与测试

```bash
npm install
npm start       # 启动面板 (默认 http://localhost:8899)
npm test        # 运行全量端到端自动化测试（含 Master + 真实 Agent 反向隧道与 TCP/UDP 转发）
```

常用环境变量：
- `HOST`：监听地址，默认 `0.0.0.0`（配置 `DOMAIN` 时自动设为 `127.0.0.1`）
- `PORT`：内部监听端口，默认 `8899`
- `PUBLIC_URL`：对外访问根地址（用于生成 Agent 接入命令，如 `https://panel.example.com`）
- `TRUST_PROXY=1`：置于 Caddy / Nginx / Cloudflare HTTPS 反向代理后时开启
- `ADMIN_USER` / `ADMIN_PASS`：首次启动初始化管理员账号
- `MASTER_KEY`：凭据加密主密钥（默认自动生成保存至 `data/.master.key`）

---

## 📁 目录结构

```text
ec2-forward-panel/
├── src/
│   ├── server.js          # Master 总控 HTTP + WebSocket 主服务
│   ├── agent.js           # 轻量级 Relay Agent（反向连接 + 本地规则缓存）
│   ├── config.js          # 环境变量与路径配置
│   ├── routes/            # auth / gateways / nodes / rules / credentials / scripts / system
│   └── services/          # db / crypto / auth / forwardCore / forwarder / agentHub / ssh / hostInfo
├── public/                # 单页 Web 前端、本地 xterm.js 与 RelayGate 品牌图标资源
├── test/verify.js         # 端到端自动化测试
├── deploy.sh              # Master 零交互一键部署脚本（支持 Caddy 自动 HTTPS）
├── agent-install.sh       # Relay Agent 零交互一键接入脚本
└── install.sh             # 本地克隆安装脚本
```

## 🔒 安全建议

- 生产环境建议绑定域名并开启 HTTPS（保护登录密码、凭据提交、Web SSH 与 Agent 通信），或配合云安全组限制管理面板访问来源 IP。
- 如果反向代理使用 Nginx，需开启 WebSocket `Upgrade` 转发以支持 `/ws/live`、`/ws/ssh/*` 和 `/ws/agent`。

## License

ISC
