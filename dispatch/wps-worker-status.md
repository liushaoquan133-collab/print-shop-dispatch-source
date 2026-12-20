# WPS 自动核页 · 只读排查（2026-11-08）

> 范围：只读摸现状，不改生产、不接商户/登录。供后续写 worker 用。

## 结论（一句话）

**后端已有 WPS 适配器与测试，生产未配置 `DISPATCH_WPS_WORKER`，Office/需 WPS 的文件一律走老板人工核页；PDF/图片走本机 Python（pypdf/Pillow）预计页，且不会被标成 WPS 核验。**

## 代码落点

| 文件 | 作用 |
|------|------|
| `dispatch/server/lib/customer-wps.js` | WPS worker 适配器：读 `DISPATCH_WPS_WORKER`，`execFile(worker, [绝对路径, 扩展名])`，要求 stdout JSON 含 `engine:"wps"` 且 pages 为 1～10000 整数 |
| `dispatch/server/test/customer-wps.test.js` | 未配置 / 假引擎 / 超时 → `verified:false`，不造假页数 |
| `dispatch/server/lib/customer-files.js` | 上传后：图片走本地校验；`.pdf/.doc/.docx` 再调 `inspectWps`（未配置则人工） |
| `dispatch/server/lib/customer-inspect-print-file.py` | PDF/图片本地解析（预计页），**不是** WPS；Office 直接提示人工 |
| `dispatch/customer-business.md` | 约定：未配置 worker 时人工 WPS；禁止把 pypdf 估算标成 WPS |

## 约定契约（接 worker 时必须满足）

1. 环境变量：`DISPATCH_WPS_WORKER` = 可执行文件路径（生产机上）
2. 入参：`[原件绝对路径, 扩展名]`，扩展名含点，如 `.docx`
3. 超时：30s；失败/无配置 → `verified:false`，`verification:'wps-review'`
4. 成功 JSON 示例：`{"engine":"wps","pages":3}`
5. 仅处理 `.pdf` / `.doc` / `.docx`；其它扩展不调 worker

## 生产现状（据 customer-business.md / 当前线上部署）

- 已有独立 Python：`/opt/yikotian-customer-python`（pypdf/Pillow）做预计页
- **未**配置 `DISPATCH_WPS_WORKER`，也未把客户文件送 WPS 云
- 老板在客户工作台按 WPS 打印预览人工核页并填费

## 后续写码建议（未开工）

1. 在可跑 WPS 的机器上实现最小 worker：调 WPS 打印预览/页数 API → 打上述 JSON
2. systemd/env 只加 `DISPATCH_WPS_WORKER`，不动业务 JSON
3. 先测 `npm run test:customer-approved` 里的 `customer-wps.test.js`，再真机上传 .docx 看 `verified:true`
4. 与支付/登录无关，可并行；密钥类材料仍等阿全

## 明确不做什么（本排查）

- 不改生产 env / 服务
- 不实现 worker 本体（等定跑在哪台机、用哪版 WPS）
- 不碰支付、微信登录
