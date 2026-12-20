# ☁️ 派单系统 Cloudflare 版（GitHub + Cloudflare Workers）

把老板管理后台 + 骑手端网页 + 后端 API 全部部署到 Cloudflare（免费额度），
不需要买服务器、不需要备案、不需要微信小程序。

## 架构

```
GitHub 仓库（代码）
   │  push 自动触发 GitHub Actions
   ▼
Cloudflare Workers（https://xxx.workers.dev）
   ├── /           → 老板管理后台（assets/index.html）
   ├── /rider.html → 骑手端网页（assets/rider.html）
   └── /api/*      → 后端接口（src/worker.js）
                        └── D1 数据库（订单/骑手/账号，云端持久化）
```

- 骑手端每 5 秒自动刷新（Cloudflare 免费版不支持 WebSocket 广播，用轮询代替，小店规模无感）
- 抢单是数据库级原子操作（UPDATE ... WHERE status='PENDING'），并发不会超卖

## 一、注册 Cloudflare（免费，5分钟）

1. 打开 https://dash.cloudflare.com/sign-up ，用邮箱注册
2. 无需绑卡、无需任何费用

## 二、本地部署（一次性，我帮你执行）

在项目目录（含 wrangler.toml）执行：

```bash
npm install          # 安装 wrangler（仅开发工具）
npx wrangler login   # 浏览器弹出授权，点允许
npx wrangler d1 create dispatch          # 创建数据库 → 把输出的 database_id 填进 wrangler.toml
   npx wrangler d1 execute dispatch --file=./migrations/0001_init.sql   # 建表+默认账号
   npx wrangler d1 execute dispatch --file=./migrations/0002_delivery_photo.sql  # 增加送达照片字段
npx wrangler deploy  # 部署！输出 https://dispatch.xxx.workers.dev
```

部署完成后：
- 老板后台：https://dispatch.xxx.workers.dev/
- 骑手端：https://dispatch.xxx.workers.dev/rider.html
- 默认账号：admin/123456（老板）、rider1/123456、rider2/123456（骑手）

## 三、GitHub 自动部署（以后改代码 git push 就上线）

1. GitHub 新建仓库（如 dispatch），把本目录所有文件推上去：
   ```bash
   git init && git add . && git commit -m "init" && git branch -M main
   git remote add origin https://github.com/你的用户名/dispatch.git
   git push -u origin main
   ```
2. Cloudflare 生成部署令牌：dash.cloudflare.com → 右上角头像 → 我的个人资料 → API 令牌
   → 创建令牌 → 「编辑 Cloudflare Workers」模板 → 创建（记下令牌，只显示一次）
3. 账号 ID：dash.cloudflare.com 首页右侧「账户 ID」
4. GitHub 仓库 → Settings → Secrets and variables → Actions → 新建两个 Secret：
   - `CLOUDFLARE_API_TOKEN` = 令牌
   - `CLOUDFLARE_ACCOUNT_ID` = 账号ID
5. 之后每次 `git push`，.github/workflows/deploy.yml 自动部署

## 四、注意

- **微信里打开**：骑手在微信里点链接一般能打开（提示"非微信官方网页"→ 点继续）。
  若个别情况打不开，让骑手用手机浏览器（Safari/Chrome/UC）打开，或把链接加进"收藏"。
- **速度**：免费版节点在境外，国内访问延迟 0.2~0.5 秒，抢单可用。
- **免费额度**：每天 10 万次请求、D1 5GB 存储，小店远超够用。
- **改密码**：上线后请在老板后台修改骑手密码；修改老板密码需直接改 D1（或联系开发者）。
- **数据备份**：D1 控制台可手动导出 SQL 备份，建议每周导一次。
- **送达照片**：骑手确认送达前必须上传照片，老板后台可查看；照片以压缩后的 Base64 存在 D1，每张不超过 5MB。

## 五、测试

```bash
npm test                 # 21 项业务测试（D1 mock）
node test/worker.smoke.js  # 17 项整站冒烟测试
```

## 目录结构

```
cloudflare/
├── src/            # 后端（worker.js 入口 + db/auth/orders/riders）
├── assets/         # 静态页面（index.html 老板端、rider.html 骑手端）
├── migrations/     # 数据库建表 SQL
├── test/           # 本地测试（D1 mock + 冒烟）
├── .github/workflows/deploy.yml  # GitHub 自动部署
├── wrangler.toml   # Workers 配置（D1 绑定）
└── package.json
```
