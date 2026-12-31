# 云同步发布检查清单

云同步横跨三个仓库，并由两个独立开关控制。在后端依赖和统一认证中心 OAuth 客户端全部就绪前，必须保持关闭状态。

## 仅开启账号登录

账号会话与云简历分开发布：

- Pages 生产构建设置 `VITE_YLF_LOGIN_ENABLED=true`、`VITE_YLF_CLOUD_ENABLED=false`。
- Drive 设置 `NUXT_WEB_RESUME_LOGIN_ENABLED=true`，云简历开关 `NUXT_WEB_RESUME_ENABLED` 保持关闭。
- 主域实际由 Cloudflare Worker `web-resume` 转发静态资源到 EdgeOne Pages 的 `web-resume.yunyoujun.cn`。使用仓库 `workers/wrangler.toml` 发布 Worker；它直接处理 `/api/*`，保留 `resume.yunle.fun` 的 Origin，并使用 `YLF_LOGIN_API_ENABLED=true`、`YLF_CLOUD_API_ENABLED=false`。
- Cloudflare 为 `https://drive.yunle.fun/api/v1/web-resume/*` 配置 SSL `strict` Page Rule；否则 zone 的 Flexible SSL 会使 Worker 回源 HTTP，与 Drive 的 HTTPS 跳转形成循环。不要通过跟随重定向或关闭证书验证解决。
- 镜像 Pages 的 API 开关保持关闭；域名白名单让相同构建在镜像站仍不显示登录。
- 匿名 `/api/session` 应返回 401，`/api/documents` 应返回 404。登录不会自动上传简历，也不会覆盖本地联系资料。

### apps.yunle.fun 模拟器验收

1. 启动本地云乐坊 iOS 模拟器应用，登录测试账号。
2. 在应用内打开 `https://resume.yunle.fun/user`，点击“使用云乐坊账号登录”。必须在宿主内嵌浏览器打开，而不是系统 Safari。
3. 应出现带 Web Resume 名称及来源的宿主授权确认；确认后页面显示账号，刷新后仍保持会话。
4. 取消应回到可重试状态；未登录宿主应先引导登录，再返回授权。账号资料不得覆盖本地姓名、电话和邮箱。
5. 本地开发仅使用已注册的 `https://resume.yunle.localhost:3455`；开发后端 Origin 也需精确匹配，不要为了模拟器添加通配域名或绕过证书校验。

## 范围与生产配置

| 项目 | 生产值 |
| --- | --- |
| Web Resume Origin | `https://resume.yunle.fun` |
| 认证中心 Origin / Issuer | `https://auth.yunle.fun`（`https://auth.yunle.fun/api/auth`） |
| OAuth client / app | `web-resume-web` / `web-resume` |
| Resource | `https://api.yunle.fun` |
| Redirect | `https://resume.yunle.fun/auth/callback` |
| Scope | `openid profile email` |
| 前端认证 SDK | `@yunlefun/auth`（OAuth 2.1 / OIDC + PKCE，零 CloudBase 依赖） |
| Drive BFF 前缀 | `https://drive.yunle.fun/api/v1/web-resume` |
| Storage 服务与目录 | `storage.yunle.fun`（`YunLeFun/api/services/storage`，PostgreSQL `file_service.resume_documents` / `file_service.resume_control`） |
| 私有对象存储 | `yunlefun-private-1325586649`（`ap-shanghai`，由 Storage 服务内建 sweep/purge） |
| 单份简历上限 | 2 MiB |
| 回收站保留 | 30 天 |

唯一注册的开发 Origin 是 `https://resume.yunle.localhost:3455`，回调路径为 `/auth/callback`。预览域名和镜像站必须保持云同步关闭。

## 架构说明（无需新建后端服务）

Web Resume 直接复用云乐坊既有基础设施：

- **账号体系**：`auth.yunle.fun`（`YunLeFun/api/services/auth/src/registry.ts` 已登记 `web-resume-web` 客户端并绑定 `https://api.yunle.fun`）。
- **存储与回收站**：`YunLeFun/api/services/storage` 已迁出 CloudBase，使用 PostgreSQL 的 `file_service.resume_documents` 与 `file_service.resume_control`（`writer` 模式）以及共享私有 COS Bucket，并自带回收站清理（`resume-sweep.ts` / `resume-purge.ts`）。
- **Drive BFF 与只读浏览**：`YunLeFun/drive` 提供 `/api/v1/web-resume/*` Cookie + CSRF 边界以及 `WebResumeBrowser.vue` 只读列表。由于 `storage.yunle.fun` 的 `/v1/resume-documents` 不对浏览器开放 CORS 且需要服务端委托凭证，主站继续通过薄 Worker 代理（`workers/main-domain.js` + `functions/api/[[path]].js`）转发 `/api/*`。

## 部署前检查

1. 确认 `YunLeFun/api/services/storage` 的 PostgreSQL 表 `file_service.resume_documents` 已就绪，且 `file_service.resume_control.mode` 为 `writer`；确认内建 sweep/purge 正常运行。
2. 确认服务间委托令牌已按环境配置：`WEB_RESUME_STORAGE_INTERNAL_TOKEN`、`WEB_RESUME_STORAGE_WRITER_TOKEN`、`WEB_RESUME_DIRECTORY_TOKEN`（至少 32 bytes，彼此独立）。令牌不得出现在公开变量或 `VITE_` 变量中。
3. 私有 COS Bucket `yunlefun-private-1325586649`（`ap-shanghai`）保持 private。CORS 只允许精确生产 Origin（`https://resume.yunle.fun`）、`PUT` 和 `Content-Type`，不得使用通配 Origin 或携带凭据的跨域规则。
4. 为 Drive 配好全部 `NUXT_WEB_RESUME_*`（`NUXT_WEB_RESUME_DOCUMENTS_URL`、`NUXT_WEB_RESUME_STORAGE_URL` 及对应 secret token），先保持 `NUXT_WEB_RESUME_ENABLED=false`。确认会话存储、统一认证中心（`https://auth.yunle.fun`）和 CSRF secret 健康。
5. 确认 `YunLeFun/api` 的 `services/auth/src/registry.ts` 已登记 `web-resume-web` 客户端，回调地址为 `${origin}/auth/callback` 并绑定资源 `https://api.yunle.fun`。
6. 确认主域 Cloudflare Worker `workers/wrangler.toml` 的静态资源回源地址为 `https://web-resume.yunyoujun.cn`，且 `https://drive.yunle.fun/api/v1/web-resume/*` 已启用 SSL `strict` Page Rule。

## 开启顺序

1. 在 Drive 开启 `NUXT_WEB_RESUME_ENABLED=true`。前端尚未开启时，先确认匿名请求返回 `401`、非允许 Origin 返回 `403`，并用获准测试账号验证 Drive 只读入口。
2. 使用真实测试账号完成 OIDC 登录、首次保存、自动保存、下载、冲突副本、回收站、恢复、退出和第二设备会话。核对原始 YAML 校验和及共享配额变化。
3. 使用 `edgeone.json` / `apps/web/.env.example` 中的生产配置，并设置 `VITE_YLF_CLOUD_ENABLED=true` 构建 Web Resume；同一发布中开启 Cloudflare Worker 运行时开关 `YLF_CLOUD_API_ENABLED="true"`（位于 `workers/wrangler.toml`）。
4. 在桌面端和移动端完成浏览器冒烟。桌面端应同时显示右上角账号入口和“我的”，移动端只显示底部“我的”。
5. 观察会话交换、存储 reserve/finalize 失败、冲突副本率、配额变化和回收站清理错误，再逐步扩大流量。

## 回滚

先关闭 `YLF_CLOUD_API_ENABLED`，切断同源代理，再关闭 `NUXT_WEB_RESUME_ENABLED`。随后可以用 `VITE_YLF_CLOUD_ENABLED=false` 重新构建前端以隐藏界面。保留 OAuth 客户端登记、`file_service.resume_documents` 表、私有 COS 对象和清理任务，确保已有用户数据仍可恢复；回滚不得删除云端简历。
