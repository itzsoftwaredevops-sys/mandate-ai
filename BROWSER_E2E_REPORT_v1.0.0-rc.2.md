# MANDATE AI — Browser E2E Verification Report (`v1.0.0-rc.2`)

**Date:** 2026-12-14  
**Runner:** `@playwright/test` (headless local Google Chrome channel)  
**Target Server:** Live `next start -p 3005 -H 127.0.0.1` running the `v1.0.0-rc.2` production build against local PostgreSQL `mandate_ai`  
**Spec File:** [e2e/trust-lifecycle.spec.ts](e2e/trust-lifecycle.spec.ts) (`npx playwright test`)  
**Result:** **3/3 passed (14.3s), 0 page errors**

---

## Executed Browser & Wire-Level Acceptance Cases

| # | Test Case | Workflows Verified | Result |
| --- | --- | --- | --- |
| 1 | Live HTTP Security Headers (`F-05`) & Global Body Limit (`F-14`) | Verified `/api/v1/health` returns `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `CSP frame-ancestors 'none'`, and omits `X-Powered-By`. Verified `>256 KiB` JSON POST to `/api/v1/auth/login` returns live `413 PAYLOAD_TOO_LARGE`. | **PASS (189 ms)** |
| 2 | Full Browser Trust Lifecycle (`F-11` + Arena + Audit) | Real Chrome login at `/login` (`owner@mandate.dev`), verified `HttpOnly` `mandate_session` cookie, navigated `/approvals`, `/dashboard`, `/agents`, `/policies`, `/actions`, `/arena` (executed live `unauthorized-db-deletion` scenario -> `201`, `passed: true`, `actualOutcome: BLOCKED`), `/audit`, signed out via `POST /api/v1/auth/logout` (`revoked: true`), replayed captured cookie to `/api/v1/auth/me` (`401 SESSION_REVOKED`) and `/api/v1/dashboard/overview` (`401`). `0` uncaught browser `pageerror`s. | **PASS (3.9 s)** |
| 3 | RBAC Unauthorized Role Enforcement | Signed in as `viewer@mandate.dev`, verified `POST /api/v1/arena/runs` and `POST /api/v1/policies` both return `403`, and cleanly revoked the viewer session on logout. | **PASS (1.6 s)** |

---

## Scope & Limitations Honesty Note

- Covered via Playwright browser E2E: Live wire headers, `413` body limit, Login, Dashboard, Agents, Policies, Actions, Approvals page load, Arena live scenario execution, Audit page load, Logout server-side revocation, revoked session replay rejection, and `VIEWER` RBAC enforcement.
- Multi-step approval click-through (creating a new payment approval, approving it, attempting replay, and testing policy drift) is already exhaustively verified in live PostgreSQL API/service integration suites (`approvals-audit-api.integration.test.ts`, `approvals-and-audit.integration.test.ts`, `rc-verification.integration.test.ts`) and can be expanded into additional UI-click E2E specs post-RC.
