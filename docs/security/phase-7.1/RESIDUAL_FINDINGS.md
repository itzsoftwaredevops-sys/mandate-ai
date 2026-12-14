# MANDATE AI — Phase 7.1 Residual Findings & Deferred Items (`v1.0.0-rc.1`)

**Audit Date:** 2026-12-14  
**Baseline Commit:** `a3511f4` (`main`)

---

## 1. Remaining Unresolved MEDIUM Finding from Independent Security Audit

### `F-11` — Stateless 12-Hour HMAC Session Tokens Cannot Be Server-Side Revoked on Logout
- **Severity:** MEDIUM (preserved from independent audit; not downgraded)
- **Affected Component:** `packages/core/src/session.ts`, `packages/core/src/identity-service.ts`, `apps/web/src/app/api/v1/auth/logout/route.ts`
- **Attack Preconditions:** An attacker obtains a user's valid HMAC-SHA256 session token (e.g., via compromised client endpoint, local proxy interception, or stolen bearer token) *before* the user clicks Logout, and replays that token within its remaining 12-hour TTL.
- **Potential Impact:** `POST /api/v1/auth/logout` clears the browser `HttpOnly` cookie (`maxAge: 0`), but because session tokens are stateless HMAC-signed payloads without a server-side `jti` revocation table, a previously exfiltrated copy of the token remains accepted until its 12-hour `exp` timestamp (unless the user's membership is removed or `AUTH_SESSION_SECRET` is rotated).
- **Affected Security Domains:** Authentication / Session lifecycle. Does **not** break tenant isolation, RBAC enforcement, ActionGateway authorization, approval binding, or audit chain integrity.
- **Existing Mitigations:**
  - `HttpOnly`, `SameSite=Lax`, and `Secure` (in production) cookie attributes minimize client-side token theft.
  - `IdentityService.resolveSession()` re-queries PostgreSQL on every request for current user and organization membership/role, so removing a user or demoting their role takes effect immediately.
  - 12-hour hard TTL bounds the maximum exposure window.
- **Why Deferred in Phase 7:** Adding a `sessions` / `revoked_tokens` Prisma table requires an additional database migration and session-cleanup job; deferred to post-RC production hardening to preserve RC freeze stability.
- **Local RC Acceptability:** **Acceptable for local RC / demo evaluation only.** **Must be remediated before multi-user public production deployment.**

---

## 2. Additional Documented Post-RC Hardening Items (From Phase 7 Remediation Log & Phase 7.1 Review)

| ID | Severity | Component | Limitation / Residual Risk | Local RC Disposition | Required Before Public Production |
| --- | --- | --- | --- | --- | --- |
| **F-12** | MEDIUM | `packages/core/src/crypto.ts` | Password & agent credential hashing uses synchronous `crypto.scryptSync` (~85 ms CPU per verify). Protected locally by `enforceAuthRateLimit` (20/min/IP), but high-concurrency bursts could stall the Node.js event loop. | Acceptable for local RC | Migrate to async `crypto.scrypt` |
| **F-13** | MEDIUM | `packages/core/src/audit-service.ts`, `api-helpers.ts`, `action-gateway.ts`, `arena-service.ts` | Ed25519 private keys are stored in local `.mandate-keys/` directory, and auth/agent/Gemini/Arena rate-limit windows are in-memory (`Map`, single-node, reset on restart). | Acceptable for local single-node RC | Use KMS/HSM for signing keys, WORM external checkpoint anchoring, and Redis/DB rate limiting |
| **F-14** *(new in Phase 7.1)* | LOW–MEDIUM | `apps/web/src/lib/api-helpers.ts` (`parseJsonBody`) | `parseJsonBody()` calls `request.json()` without an explicit global byte-size guard prior to Zod schema parsing, leaving non-gateway routes reliant on framework defaults (amplifies `DEP-01` `zod` GHSA-mrhx-c7xc-m3w5 reachability if publicly exposed). | Acceptable for local RC | Enforce explicit byte-size cap (e.g. `256 KB`) in `parseJsonBody()` and upgrade to Zod 4 |
| **F-15** *(new in Phase 7.1)* | LOW | Workspace `package.json` metadata | Root `package.json`, `apps/web`, `@mandate/agent-sdk`, and `/api/v1/health` are `1.0.0-rc.1`, while the 6 internal private workspace packages (`@mandate/core`, `policy-engine`, `risk-engine`, `audit-engine`, `shared-types`, `test-fixtures`) remain at `0.1.0`. | Acceptable (all 6 are `"private": true`) | Align all workspace versions to `1.0.0` at GA |
| **F-16** *(new in Phase 7.1)* | LOW | Test coverage gaps on 3 Phase 7 hardening controls | `enforceAuthRateLimit` (F-07), `next.config.ts` security headers (F-05), and `getRiskAndExplanationService`/`getActionGateway` singleton reuse (F-04) are verified in source code and production build, but lack dedicated automated HTTP/unit assertions. | Acceptable for local RC | Add targeted unit/HTTP tests before GA |
