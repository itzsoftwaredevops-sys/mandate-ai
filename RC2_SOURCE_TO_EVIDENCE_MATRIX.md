# MANDATE AI — RC-2 Source-to-Evidence & Security Invariant Matrix (`v1.0.0-rc.2`)

**Audit Date:** 2026-12-14  
**Baseline Commit:** `a3511f49f5571cc85dba8c2f5bd07e93cd302f23` (`main`)

---

## 1. Phase 7.2 / 7.3 Modified Source-to-Evidence Mapping

| Group | Source File(s) | Requirement / Finding | Regression Evidence | Status |
| --- | --- | --- | --- | --- |
| HTTP Request-Body Limit | `apps/web/src/lib/api-helpers.ts` | `F-14` (`256 KiB` bounded stream reader, `413`/`415`/`400`) | `apps/web/src/lib/api-helpers.test.ts` (6 tests) + live `413` in `e2e/trust-lifecycle.spec.ts`; 0 direct bypasses across all 50 API routes | **Verified by Automated Tests & Direct Audit** |
| Session Revocation | `packages/core/src/session.ts`, `identity-store.ts`, `identity-service.ts`, `apps/web/src/app/api/v1/auth/{login,logout,me,register}/route.ts`, `schema.prisma`, `migrations/20261214074500_phase7_2_revocable_sessions/` | `F-11` (DB-backed revocable `v2` sessions, SHA-256 `tokenHash`, `Cache-Control: no-store`, legacy `v1` invalidation) | `packages/core/src/phase7-2-security.integration.test.ts`, `session.test.ts`, live Chrome logout-replay test in `e2e/trust-lifecycle.spec.ts` | **Verified by Automated Tests & Live E2E** |
| Async Password/Credential KDF | `packages/core/src/crypto.ts`, `identity-service.ts` | `F-12` (async `crypto.scrypt`, sync-hash compatibility) | `packages/core/src/crypto.test.ts` (4 tests incl. event-loop timer ticks) + `scripts/benchmark-rc2.ts` | **Verified by Automated Tests** |
| Dependency Migration | `package.json`, `package-lock.json`, 6 workspace `package.json`, `packages/agent-sdk/src/client.ts`, `packages/core/src/arena-service.ts`, `packages/shared-types/src/{actions,policy,schemas}.ts` | `DEP-01` (`zod@4.6.7`, `GHSA-mrhx-c7xc-m3w5` resolved) | `npm ls zod --all` (`4.6.7` deduped), `npm audit --omit=dev` (0 runtime advisories), 8-workspace `typecheck`, full `vitest` suite | **Directly Verified** |
| Rate Limiting & Signing | `packages/core/src/rate-limit.ts`, `packages/core/src/index.ts`, `apps/web/src/lib/api-helpers.ts` | `F-04`, `F-07`, `F-13` (singletons, `429` + `Retry-After`, bounded `InMemoryRateLimitStore`, `RateLimitStore` interface) | `api-helpers.test.ts`, `phase7-2-security.integration.test.ts` (local single-node; distributed Redis/KMS **Designed / Deferred**) | **Verified Locally; Prod Deferred** |
| HTTP Security Headers | `apps/web/next.config.ts` | `F-05` (`X-Frame-Options`, `nosniff`, `CSP`, `Referrer-Policy`, `Permissions-Policy`, no `X-Powered-By`) | `api-helpers.test.ts` + live wire headers in `e2e/trust-lifecycle.spec.ts` | **Verified by Automated Tests & Live HTTP** |
| Reproducibility & E2E | `scripts/benchmark-rc2.ts`, `playwright.config.ts`, `e2e/trust-lifecycle.spec.ts` | `F-16` (disposable-DB benchmarks + live Chrome E2E) | `PERFORMANCE_BENCHMARK_REPORT_v1.0.0-rc.2.md`, `BROWSER_E2E_REPORT_v1.0.0-rc.2.md` | **Directly Executed** |

---

## 2. 22 Security Invariants Verification Matrix

| # | Invariant | Enforcement Source | Automated / Direct Evidence | Status |
| --- | --- | --- | --- | --- |
| 1 | Default-deny authorization | `packages/policy-engine/src/evaluator.ts` | `evaluator.test.ts` | **VERIFIED** |
| 2 | Explicit deny overrides allow | `packages/policy-engine/src/evaluator.ts` | `evaluator.test.ts` | **VERIFIED** |
| 3 | AI cannot authorize its own actions | `packages/core/src/gemini-advisor.ts`, `action-gateway.ts` | `gemini-advisor.test.ts`, `rc-verification.integration.test.ts` | **VERIFIED** |
| 4 | Risk scoring cannot authorize execution | `packages/risk-engine/src/calculator.ts`, `action-gateway.ts` | `calculator.test.ts`, `action-gateway.integration.test.ts` | **VERIFIED** |
| 5 | Every tool execution passes through ActionGateway | `packages/core/src/action-gateway.ts`, `sandbox-tools.ts` | `action-gateway.integration.test.ts`, `actions-api.integration.test.ts` | **VERIFIED** |
| 6 | Agent credentials securely hashed (`scrypt`) | `packages/core/src/crypto.ts`, `identity-service.ts` | `crypto.test.ts`, `identity-service.test.ts` | **VERIFIED** |
| 7 | Tenant isolation enforced server-side | All `*Service` classes + Prisma `organizationId` filters | All 8 live PG integration suites | **VERIFIED** |
| 8 | Approval binds exact canonical payload hash | `packages/core/src/approval-service.ts`, `action-gateway.ts` | `approvals-and-audit.integration.test.ts` | **VERIFIED** |
| 9 | Approval expiration checked at execution | `packages/core/src/approval-service.ts`, `action-gateway.ts` | `approvals-and-audit.integration.test.ts` | **VERIFIED** |
| 10 | Policy drift invalidates unsafe approvals | `packages/core/src/approval-service.ts`, `action-gateway.ts` | `rc-verification.integration.test.ts` (emergency `DENY` test) | **VERIFIED** |
| 11 | Idempotency prevents duplicate gateway execution | `packages/core/src/action-gateway.ts` + DB unique index | `action-gateway.integration.test.ts` (3x concurrent -> 1 exec) | **VERIFIED** |
| 12 | Gemini failures cannot produce automatic authorization | `packages/core/src/gemini-advisor.ts` | `gemini-advisor.test.ts`, `explanations-risk-api.integration.test.ts` | **VERIFIED** |
| 13 | Audit verification detects tampering | `packages/audit-engine/src/{chain,ed25519,verify-cli}.ts` | `ed25519.test.ts` (incl. offline CLI subprocess) | **VERIFIED** |
| 14 | Private keys outside DB and client/SDK bundles | `packages/core/src/audit-service.ts`, `.gitignore` | Phase 7.1/7.3 bundle & Git scans (`0` hits) | **VERIFIED** |
| 15 | Human sessions server-side revocable | `packages/core/src/{session,identity-service,identity-store}.ts`, `user_sessions` | `phase7-2-security.integration.test.ts` | **VERIFIED** |
| 16 | Logout revokes corresponding session | `apps/web/src/app/api/v1/auth/logout/route.ts` | `phase7-2-security.integration.test.ts` + live Chrome E2E | **VERIFIED** |
| 17 | Oversized HTTP bodies rejected before business logic | `apps/web/src/lib/api-helpers.ts` (`readBoundedUtf8Body`) | `api-helpers.test.ts` + live HTTP `413` E2E; `0` route bypasses | **VERIFIED** |
| 18 | Disabled tools cannot execute | `packages/core/src/action-gateway.ts` (`dbTool.isEnabled`) | `phase7-2-security.integration.test.ts` (`409 TOOL_DEACTIVATED`) | **VERIFIED** |
| 19 | Unauthorized tool slugs cannot execute | `packages/core/src/action-gateway.ts` (`allowedToolSlugs`) | `rc-verification.integration.test.ts` (`403`) | **VERIFIED** |
| 20 | Rate-limit failure cannot bypass protected operations | `api-helpers.ts`, `action-gateway.ts`, `arena-service.ts` | `api-helpers.test.ts`, `rc-verification.integration.test.ts` | **VERIFIED** |
| 21 | Password verification does not use synchronous `scrypt` | `packages/core/src/identity-service.ts` (`verifySecretAsync`) | `crypto.test.ts` (event-loop responsiveness) + code audit | **VERIFIED** |
| 22 | Sandbox tools cannot perform real destructive external ops | `packages/core/src/sandbox-tools.ts` (synthetic fixtures only) | `action-gateway.integration.test.ts`, 10 Arena scenarios | **VERIFIED** |
