<div align="center">
  <img src="public/logo.svg" width="88" height="88" alt="RelayGate Logo" />
  <h1>RelayGate</h1>
  <p><strong>Enterprise-Grade Multi-Node TCP / UDP Traffic Relay &amp; Access Control Plane</strong></p>
  <p>轻量级分布式流量转发与远程主机管理控制台 · 开源自托管</p>

  <p>
    <img src="https://img.shields.io/badge/version-v2.1.0-2563eb?style=flat-square" alt="Version" />
    <img src="https://img.shields.io/badge/Node.js-22%2B-10b981?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22+" />
    <img src="https://img.shields.io/badge/architecture-Master%20%2B%20Agent-0ea5e9?style=flat-square" alt="Architecture" />
    <img src="https://img.shields.io/badge/encryption-AES--256--GCM-6366f1?style=flat-square" alt="Encryption" />
    <img src="https://img.shields.io/badge/license-ISC-71717a?style=flat-square" alt="License" />
  </p>

  <p>
    <a href="#-架构设计">架构设计</a> ·
    <a href="#-核心特性">核心特性</a> ·
    <a href="#-快速部署">快速部署</a> ·
    <a href="#-安全与运维">安全与运维</a>
  </p>
</div>

---

## 简介

**RelayGate** 是一款采用 **Master 控制平面 + Relay Agent 分布式中继** 架构的开源流量转发管理面板。单台控制平面（自动 HTTPS）即可统一纳管多个区域、多个云厂商的公网中继节点，适用于公网流量中转、跨区加速、多级转发、内网穿透以及 Linux SSH (`:22`) / Windows RDP (`:3389`) 集中访问管理。

> **设计原则**：中继节点无需开放任何管理端口，控制平面重启不影响正在转发的业务流量，所有敏感凭据静态加密存储。

---

## 🏗 架构设计

```mermaid
flowchart LR
    U["用户 / 浏览器"] -- "HTTPS / WSS (443)" --> C["Caddy 反向代理"]
    C -- "127.0.0.1:8899" --> M["RelayGate Master<br/>(控制平面 / SQLite / 凭据库)"]

    A1["中继节点 #1<br/>Relay Agent"] -- "出站 WSS 反向隧道" --> C
    A2["中继节点 #2<br/>Relay Agent"] -- "出站 WSS 反向隧道" --> C
    AN["中继节点 #N<br/>Relay Agent"] -- "出站 WSS 反向隧道" --> C

    A1 -- "TCP / UDP" --> T1["目标主机 / 公网 IP / 域名"]
    A2 -- "SSH :22 / 端口扫描" --> T2["Linux 目标主机"]
    AN -- "RDP :3389 (TCP+UDP)" --> T3["Windows 目标主机"]
```

- **控制平面（Master）**：承载 Web 控制台、SQLite 数据持久化、AES-256-GCM 凭据管理、命令模板与操作审计，本身不跑业务转发流量。
- **转发端（Relay Agent）**：超轻量 Node.js 守护进程，主动通过加密 WSS 反向连接 Master；规则缓存在本地磁盘（`data/rules-cache.json`），断线自动指数退避重连且**业务不断流**。

---

## ✨ 核心特性

| 维度 | 能力说明 |
| :--- | :--- |
| **分布式转发** | Master + 多中继节点架构，端口冲突检测与自动推荐按中继节点独立隔离，支持任意 IPv4 / IPv6 / 域名目标 |
| **高性能引擎** | 内置零依赖 TCP / UDP 转发核心，UDP socket 默认 **4 MB 大缓冲** + 一键 `sysctl` 内核调优（适合 Hysteria / QUIC / 游戏流量） |
| **可视化拓扑** | 三列点阵实时拓扑（`控制平面 → 中继节点 → 目标主机`），动态流动链路、按中继分组折叠与实时速率（↓ / ↑ B/s） |
| **规则流量配额** | 支持按规则设置双向流量上限（如 `200 GB`），达标即字节级瞬时断流暂停（旧版 Agent 由总控兜底暂停），防误开保护，追加配额或重置流量后自动恢复 |
| **详细主机探针** | 中继节点展示 OS / vCPU / 架构 / 运行时长 / 负载 / 内存+Swap / 磁盘 / 物理网卡实时与累计流量；目标主机展示 SSH RTT 延迟 / TCP 连接数 / 系统流量与转发联动 |
| **高效批量操作** | 支持 **批量添加目标主机**、**扫描监听端口**、**同目标端口一键转发** 与 **多端口批量转发** |
| **远程访问** | 内置本地托管 `xterm.js` **Web SSH 终端**（FinalShell 风格可折叠命令模板面板，预置 10 个常用脚本），Windows RDP 免 SSH 凭据管理 |
| **全局凭据与效率** | AES-256-GCM 加密凭据管理（密码 / `.pem` 私钥，支持设为默认与批量同步更新），全局 **`Ctrl/Cmd + K` 快速指令面板** |
| **企业级安全** | `deploy.sh` 一键集成 **Caddy 自动 HTTPS**、双栏分屏登录页、`scrypt` 加盐密码、登录限速、会话管理、全量审计日志、安全配置导出（不含密钥） |
| **自动化运维** | 后台定时巡检在线 Linux 主机 CPU / 内存 / 磁盘指标（可在系统设置调整间隔），按中继汇总防火墙 / 安全组待放行端口 |

---

## 🚀 快速部署

支持 **Debian / Ubuntu / Amazon Linux 2 & 2023 / CentOS / RHEL / Rocky / AlmaLinux**，全程零交互全自动。

### 1. 部署控制平面 Master（推荐绑定域名 + 自动 HTTPS）

将域名（如 `panel.example.com`）A 记录解析到控制平面服务器公网 IP，并在防火墙 / 安全组放行 **`TCP 80` 与 `443`**：

```bash
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo env DOMAIN=panel.example.com bash
```

> 部署完成后终端将输出 **`https://panel.example.com`**、**随机管理员账号与随机强密码**（初始密码写入数据库后立即从 `.env` 移除）。内部服务仅监听 `127.0.0.1:8899`，不直接暴露公网。

<details>
<summary>暂不绑定域名（IP + 端口模式）与无损升级说明</summary>

```bash
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo bash
# 自定义端口
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo env PORT=9000 bash
```

重复执行上述命令会自动**无损升级代码**，自动保留原有数据库、中继节点、目标主机、转发规则、账号密码以及已有 `DOMAIN` / HTTPS / `.env` 自定义配置。

</details>

### 2. 接入公网中继节点（Relay Agent）

登录控制台 → **「中继节点」→「+ 接入中继」**，复制生成的一键命令到对应中继服务器执行即可：

```bash
curl -fsSL https://panel.example.com/agent-install.sh | sudo env MASTER_URL="https://panel.example.com" AGENT_TOKEN="<token>" bash
```

> Agent 自动完成 Node.js 22 安装、`sysctl` UDP 缓冲调优（`rmem_max/wmem_max = 16 MB`）、拉取轻量组件并注册 `relaygate-agent.service` 开机自启。**无需在安全组开放任何管理端口**，仅需放行业务转发端口。
>
> **无损升级 Agent**：重新执行该中继节点的「接入命令」即可升级（会保留已有 `.env` 自定义变量）；如需不更换 Token 原地升级，可在中继节点拉取最新 `bundle.tar.gz` 解压至 `/opt/relaygate-agent` 并重启 `relaygate-agent`。

---

## ⚙️ 环境变量参考

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `HOST` | `0.0.0.0` | 内部监听地址（配置 `DOMAIN` 时自动设为 `127.0.0.1`） |
| `PORT` | `8899` | 控制平面内部监听端口 |
| `PUBLIC_URL` | 自动推导 | 对外访问根地址，用于生成 Agent 接入命令（如 `https://panel.example.com`） |
| `TRUST_PROXY` | `0` | 置于 Caddy / Nginx / Cloudflare 反向代理后时设为 `1` |
| `ADMIN_USER` / `ADMIN_PASS` | 随机生成 | 首次启动初始化管理员账号 |
| `MASTER_KEY` | 自动生成 | 凭据加密主密钥（默认保存在 `data/.master.key`） |
| `DATA_DIR` | `./data` | 数据库、主密钥与 Agent 缓存目录 |
| `SESSION_TTL_HOURS` | `168` | 登录会话有效期（小时，默认 7 天） |
| `UDP_BUFFER_BYTES` | `4194304` | Agent / 转发引擎单个 UDP socket 收发缓冲区字节数（默认 4 MB） |
| `UDP_TIMEOUT_SEC` | `120` | UDP NAT 会话空闲超时秒数 |
| `NO_COLOR` | 空 | 设为任意非空值时禁用一键脚本终端彩色输出 |

---

## 🔒 安全与运维

- **建议始终启用 HTTPS**：保护登录会话、凭据提交、Web SSH 终端与 Agent 通信隧道。
- **最小权限暴露**：控制平面仅开放 `80`/`443`（或限定管理来源 IP）；中继节点仅放行业务端口。
- **定期轮换 Token**：可在「中继节点」卡片一键重置配对 Token，旧连接会被立即断开。
- **RDP 安全提示**：转发 Windows `3389` 时建议将公网监听端口设为非默认高位端口（如 `13389 → 3389`）或限制来源 IP。
- **常用运维命令**：
  ```bash
  # Master 控制平面
  systemctl status ec2-forward-panel
  systemctl restart ec2-forward-panel
  journalctl -u ec2-forward-panel -f

  # Relay Agent 中继节点
  systemctl status relaygate-agent
  systemctl restart relaygate-agent
  journalctl -u relaygate-agent -f
  ```

### 数据备份与恢复

备份时请**同时保留 `panel.db` 与 `.master.key`**（缺失 `.master.key` 将无法解密已保存的 SSH 密码和私钥）：

```bash
tar -czf relaygate-backup-$(date +%F).tar.gz -C /opt/ec2-forward-panel data .env
```

### 卸载

```bash
# 卸载 Master 控制平面（如需保留数据请先备份 data/）
systemctl disable --now ec2-forward-panel
rm -f /etc/systemd/system/ec2-forward-panel.service && systemctl daemon-reload
rm -rf /opt/ec2-forward-panel

# 卸载 Relay Agent 中继节点
systemctl disable --now relaygate-agent
rm -f /etc/systemd/system/relaygate-agent.service /etc/sysctl.d/99-relaygate.conf && systemctl daemon-reload
rm -rf /opt/relaygate-agent
```

### 常见问题（FAQ）

- **Caddy 无法签发 HTTPS 证书？** 确认域名 A 记录已解析到总控公网 IP，且云安全组与本机防火墙已放行 `TCP 80` 和 `443`，执行 `journalctl -u caddy -n 50 --no-pager` 查看具体原因。
- **流量配额触发后如何恢复？** 在「转发规则」页点击该规则的「流量配额管理」图标，选择追加配额（如 `+100G`）超过当前用量，或点击「重置已用流量」，系统会自动恢复转发。
- **Windows 3389 转发需要填写 SSH 凭据吗？** 不需要；选择 Windows / RDP 类型后仅需填写目标 IP 与端口（默认 `3389`），点击「创建 RDP 转发」即可自动创建 `TCP+UDP` 双协议规则。
- **控制平面重启会影响转发吗？** 不会；所有业务流量均在中继节点本地由 `relaygate-agent` 处理并持久化缓存，控制平面重启期间业务不断流。

---

## 🧪 本地开发与测试

```bash
npm install
npm start       # 启动控制平面 (http://localhost:8899)
npm test        # 运行全量端到端自动化测试（含 Master + Agent 反向隧道、TCP/UDP 转发、流量配额超额暂停与恢复、批量导入、Token 轮换）
```

## 📁 目录结构

```text
├── src/
│   ├── server.js          # Master 控制平面 HTTP + WebSocket 服务
│   ├── agent.js           # 轻量级 Relay Agent（反向 WSS 隧道 + 本地规则缓存）
│   ├── config.js          # 环境变量与路径配置
│   ├── routes/            # auth / gateways / nodes / rules / credentials / scripts / system
│   └── services/          # db / crypto / auth / forwardCore / forwarder / agentHub / monitor / ssh / hostInfo
├── public/                # 单页控制台、本地 xterm.js 与 RelayGate 品牌资源
├── test/verify.js         # 端到端自动化测试
├── deploy.sh              # Master 零交互一键部署脚本（支持 Caddy 自动 HTTPS）
├── agent-install.sh       # Relay Agent 零交互一键接入脚本（含 UDP 内核调优）
└── LICENSE                # ISC License
```

## License

Released under the [ISC License](LICENSE).
