# Cloud sync rollout checklist

Cloud sync spans three repositories and two independent feature flags. It must remain fail-closed until every backend dependency and the OAuth client entry are ready.

## Scope and production values

| Component | Production value |
| --- | --- |
| Web Resume origin | `https://resume.yunle.fun` |
| Auth origin / issuer | `https://auth.yunle.fun` (`https://auth.yunle.fun/api/auth`) |
| OAuth client / app | `web-resume-web` / `web-resume` |
| Resource | `https://api.yunle.fun` |
| Redirect | `https://resume.yunle.fun/auth/callback` |
| Scope | `openid profile email` |
| Browser auth SDK | `@yunlefun/auth` (OAuth 2.1 / OIDC + PKCE, zero CloudBase dependency) |
| Drive BFF prefix | `https://drive.yunle.fun/api/v1/web-resume` |
| Storage service & directory | `storage.yunle.fun` (`YunLeFun/api/services/storage`, PostgreSQL `file_service.resume_documents` / `file_service.resume_control`) |
| Private object storage | `yunlefun-private-1325586649` (`ap-shanghai`, native sweep/purge inside Storage service) |
| Resume object limit | 2 MiB |
| Trash retention | 30 days |

The only registered development origin is `https://resume.yunle.localhost:3455`, with redirect `/auth/callback`. Preview domains and mirrors must keep cloud sync disabled.

## Architecture (no new backend service)

Web Resume reuses existing YunLeFun infrastructure directly:

- **Account system**: `auth.yunle.fun` (`YunLeFun/api/services/auth/src/registry.ts` already registers `web-resume-web` bound to `https://api.yunle.fun`).
- **Storage & Trash**: `YunLeFun/api/services/storage` migrated off CloudBase to PostgreSQL (`file_service.resume_documents` and `file_service.resume_control` in `writer` mode) and the shared private COS bucket, with built-in sweep/purge (`resume-sweep.ts` / `resume-purge.ts`).
- **Drive BFF & browser**: `YunLeFun/drive` serves `/api/v1/web-resume/*` (HttpOnly cookie + CSRF) and the read-only `WebResumeBrowser.vue` view. Because `storage.yunle.fun`'s `/v1/resume-documents` rejects browser CORS and requires server-side delegated credentials, the main domain keeps the thin Worker proxy (`workers/main-domain.js` + `functions/api/[[path]].js`) for `/api/*`.

## Pre-deployment checks

1. Confirm `YunLeFun/api/services/storage` has `file_service.resume_documents` ready with `file_service.resume_control.mode = 'writer'`, and verify native sweep/purge jobs are healthy.
2. Confirm independent server-side delegation tokens (at least 32 bytes each): `WEB_RESUME_STORAGE_INTERNAL_TOKEN`, `WEB_RESUME_STORAGE_WRITER_TOKEN`, and `WEB_RESUME_DIRECTORY_TOKEN`. Never expose any token through a public or `VITE_` variable.
3. Keep the private COS bucket `yunlefun-private-1325586649` (`ap-shanghai`) private. Its CORS rule must allow the exact production origin (`https://resume.yunle.fun`), `PUT`, and `Content-Type`; do not use wildcard origins or credentialed CORS.
4. Deploy Drive with all `NUXT_WEB_RESUME_*` values configured (`NUXT_WEB_RESUME_DOCUMENTS_URL`, `NUXT_WEB_RESUME_STORAGE_URL`, and matching secret tokens) while keeping `NUXT_WEB_RESUME_ENABLED=false`. Confirm its session store, auth origin (`https://auth.yunle.fun`), and CSRF secret are healthy.
5. Confirm the `web-resume-web` OAuth client is registered in `YunLeFun/api` (`services/auth/src/registry.ts`) with exact callback `${origin}/auth/callback` and bound to `https://api.yunle.fun`.
6. Confirm `workers/wrangler.toml` proxies static assets to `https://web-resume.yunyoujun.cn` and the Cloudflare Page Rule for `https://drive.yunle.fun/api/v1/web-resume/*` sets SSL to `strict`.

## Enablement order

1. Enable `NUXT_WEB_RESUME_ENABLED=true` on Drive. Before the frontend is enabled, verify anonymous calls return `401`, disallowed origins return `403`, and the read-only Drive connector works for an authorized test account.
2. Run a real test account through OIDC login, first save, autosave, download, conflict copy, Trash, restore, logout, and a second-device session. Verify the raw YAML checksum and shared quota deltas.
3. Build Web Resume with `VITE_YLF_CLOUD_ENABLED=true` in `edgeone.json` (matching `apps/web/.env.example`). Enable the Cloudflare Worker runtime flag `YLF_CLOUD_API_ENABLED="true"` in `workers/wrangler.toml` in the same release.
4. Run browser smoke tests on desktop and mobile. Desktop must show the account control in the top-right and “My” navigation; mobile must show only the bottom “My” entry.
5. Observe session exchange failures, storage reserve/finalize failures, conflict-copy rate, quota changes, and sweeper errors before expanding traffic.

## Rollback

Disable `YLF_CLOUD_API_ENABLED` first to close the same-origin proxy, then disable `NUXT_WEB_RESUME_ENABLED`. A later frontend build may set `VITE_YLF_CLOUD_ENABLED=false` to hide the UI. Keep the OAuth client registration, `file_service.resume_documents` table, private COS objects, and native sweep jobs in place so existing user data remains recoverable; rollback must not delete cloud resumes.

## Account-only rollout

Set `VITE_YLF_LOGIN_ENABLED=true` in the production `edgeone.json` build and `NUXT_WEB_RESUME_LOGIN_ENABLED=true` in Drive. Keep the cloud storage flags disabled. Deploy `workers/wrangler.toml` for the main domain: the Worker handles `/api/*` directly before proxying static assets to `web-resume.yunyoujun.cn`, preserving the registered Origin. Mirror API flags remain off. Verify anonymous session requests return 401 and document requests return 404.

For the local Apps iOS simulator, sign in to a test account, open `https://resume.yunle.fun/user` in the host web view, and exercise consent, cancellation, session reload, and logout. Signing in must not upload a resume or replace local contact details.

The Cloudflare Page Rule for `https://drive.yunle.fun/api/v1/web-resume/*` must set SSL to `strict`. The zone-level Flexible setting otherwise causes an HTTP-to-HTTPS redirect loop on Worker subrequests. Keep certificate validation enabled.
