<div align="center">
  <img src="public/logo.svg" width="84" height="84" alt="RelayGate Logo" />
  <h1>RelayGate · EC2 端口转发管理面板</h1>
  <p>部署在公网入口 EC2 上的轻量级 Web 控制台，统一管理内网 Linux (SSH :22) / Windows (RDP :3389) 实例与 TCP/UDP 端口转发。</p>
</div>

## ✨ 核心功能

- **内置 TCP / UDP 转发引擎**：无需改动系统 `iptables`，支持 `TCP`、`UDP`、`TCP+UDP` 热添加、启停、编辑、重启、端口冲突检测、自动推荐空闲公网端口，重启服务后自动恢复。
- **实时转发拓扑与监控**：概览页动态 SVG 展示 `外部访客 → 公网入口 EC2 → 各内网实例` 的转发链路，搭配本机 CPU / 内存 / 磁盘圆环仪表盘与 **AWS 安全组放行端口清单** 一键复制。
- **Linux (:22) 与 Windows (:3389) 节点一眼区分**：
  - **Linux · SSH (22)**：SSH 在线状态与延迟、CPU/内存/磁盘监控、**一键扫描内网监听端口**、**一键转发 SSH**。
  - **Windows · RDP (3389)**：免 SSH 密码、免 SSH 检测，**一键转发 RDP (`TCP+UDP → :3389`)** 并复制 `公网IP:端口`。
- **凭据库（AES-256-GCM 加密）**：保存通用的 `root` / `ubuntu` 密码或 `.pem` 私钥模板并设为默认，添加新机器只需填写「名称 + 内网 IP」，支持批量同步更新已关联节点。
- **FinalShell 风格 Web SSH 快捷脚本**：内置本地托管 `xterm.js` 终端 + 右侧可折叠「快捷命令」面板，预置 10 个常用运维脚本（系统信息、监听端口、Top 进程、BBR、Docker 等），支持自定义多行脚本、搜索、自动回车/仅填入切换与高危命令二次确认。
- **安全与体验**：深色 / 浅色双主题、全表单密码显隐小眼睛切换、`scrypt` 加盐管理员密码、登录限速、活跃会话管理、审计日志、无敏感凭据配置导出。

## 🚀 一键部署（公网 EC2 · 零交互全自动）

在一台全新的 **Debian / Ubuntu / Amazon Linux 2 & 2023 / CentOS / RHEL / Rocky / AlmaLinux** 机器上直接执行（自动安装 Node.js 22、拉取代码、生成随机账号密码、配置 `systemd` 开机自启并在末尾打印访问信息）：

```bash
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo bash
```

自定义监听端口：

```bash
curl -fsSL https://raw.githubusercontent.com/obace/ec2-forward-panel/main/deploy.sh | sudo env PORT=9000 bash
```

> 重复执行同一命令会自动**无损升级代码**，保留原有的数据库、节点、转发规则和账号密码。

或手动克隆安装：

```bash
git clone https://github.com/obace/ec2-forward-panel.git
cd ec2-forward-panel
sudo bash install.sh
```

部署完成后：
1. 复制终端输出的 **访问地址 (`http://<公网IP>:<端口>`)、随机账号、随机密码**（或手动克隆安装时查看 `data/init-credentials.txt`）。
2. 在 **AWS EC2 安全组** 入站规则中放行面板端口（默认 `TCP 8899`）及后续创建的公网转发端口（建议一次放行一段端口，如 `10000-10100`）。
3. 浏览器登录控制台，建议第一时间在「系统设置」中修改账号密码。

## 🛠️ 本地开发与测试

```bash
npm install
npm start       # 启动面板 (默认 http://localhost:8899)
npm test        # 运行端到端自动化测试（鉴权、AES加密、TCP/UDP转发、凭据库、脚本、Windows RDP）
```

常用环境变量：
- `HOST`：监听地址，默认 `0.0.0.0`
- `PORT`：面板端口，默认 `8899`
- `ADMIN_USER` / `ADMIN_PASS`：首次启动初始化管理员账号
- `MASTER_KEY`：凭据加密主密钥（默认自动生成保存至 `data/.master.key`）
- `TRUST_PROXY=1`：置于 Nginx / Caddy HTTPS 反向代理后时开启

## 📁 目录结构

```text
ec2-forward-panel/
├── src/
│   ├── server.js          # HTTP + WebSocket 主服务
│   ├── config.js          # 环境变量与路径配置
│   ├── routes/            # auth / nodes / rules / credentials / scripts / system API
│   └── services/          # db / crypto / auth / forwarder / ssh / hostInfo
├── public/                # 单页 Web 前端、本地 xterm.js 与 RelayGate 品牌图标资源
├── test/verify.js         # 端到端自动化测试
├── install.sh             # 一键部署与 systemd 服务脚本
└── package.json
```

## 🔒 AWS 安全提示

- 内网 EC2 安全组只需允许来自**公网入口 EC2 安全组（或内网 IP）**的入站流量（如 `22` / `3389` / 业务端口）。
- 生产环境建议在公网 EC2 安全组将面板端口限制为仅允许自己 IP 访问，或配合 Nginx/Caddy 开启 HTTPS 反向代理（需开启 WebSocket `Upgrade` 转发以支持 `/ws/live` 与 `/ws/ssh/*`）。

## License

ISC
