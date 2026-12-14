# MANDATE AI — Phase 7.1 Release Authorization Recommendation (`v1.0.0-rc.1`)

**Review Date:** 2026-12-14  
**Baseline Commit Reviewed:** `a3511f49f5571cc85dba8c2f5bd07e93cd302f23` (`main`)  
**Release Target:** `MANDATE AI v1.0.0-rc.1`  
**Final Classification:** **B. CONDITIONALLY VERIFIED — RELEASE RESTRICTED**

---

## 1. Executive Decision

MANDATE AI `v1.0.0-rc.1` is **CONDITIONALLY VERIFIED — RELEASE RESTRICTED**.

- **Authorized Scope:** Local release candidate (`v1.0.0-rc.1`), local demonstration, hackathon evaluation, and controlled single-node local testing.
- **Restricted Scope (Not Authorized):** Public internet deployment, external multi-tenant production hosting, real financial/destructive tool connectors, or public npm registry publication of `@mandate/agent-sdk`.

---

## 2. Why Not `A` (Unconditional) and Why Not `C` (Blocked)?

### Why Not `C. NOT VERIFIED — RELEASE BLOCKED`
Every core security invariant of the control plane passed direct independent verification in Phase 7.1:
- **Zero unresolved CRITICAL or HIGH application-code vulnerabilities.**
- **Zero leaked secrets** across all 197 tracked files, all 10 reachable Git commits, 102 Next.js client bundle files, and 12 SDK `dist/` files.
- **All 5 Prisma migrations** are strictly additive (`hasDrop=false`, `hasTruncate=false`), applied cleanly on `mandate_ai`, with seed data intact (`acme-ai-ops`).
- **All automated quality gates passed directly in Phase 7.1:** `db:validate`, `prisma migrate status`, SDK build, `23/23` test files (`51/51` tests including 7 live PostgreSQL integration suites, 5 HTTP route suites, 10/10 live Arena scenarios, and offline Ed25519 CLI verifier), 8-workspace `typecheck`, `lint`, and Next.js 15.5.29 production `build`.

### Why `B. CONDITIONALLY VERIFIED — RELEASE RESTRICTED` (Instead of Unconditional `A`)
Phase 7.1 independent inspection identified four concrete constraints that must bound release scope:
1. **Runtime-Reachable HIGH Dependency Advisory (`DEP-01` + `F-14`):** `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`, HIGH, CVSS 7.5, CWE-770) is directly reachable on `/api/v1/*` JSON parsing, and `parseJsonBody()` in `apps/web/src/lib/api-helpers.ts` does not enforce an explicit global byte-size cap before Zod validation (unlike `ActionGateway` and `PolicyEngine`, which enforce 64 KB / 128 KB caps).
2. **Unresolved MEDIUM Residual Architecture Items (`F-11`, `F-12`, `F-13`):** Stateless 12-hour HMAC sessions cannot be server-side revoked on logout (`F-11`); synchronous `scryptSync` (`F-12`) can block the event loop under high-concurrency unthrottled bursts; local `.mandate-keys/` signing storage and in-memory rate-limit windows (`F-13`) are single-node only.
3. **Partial Test Coverage on 3 Phase 7 Hardening Controls (`F-16`):** `F-04` (singleton services), `F-05` (`next.config.ts` security headers), and `F-07` (`enforceAuthRateLimit` 429 response) are verified in source code and production build, but lack dedicated automated test assertions.
4. **Minor Metadata & E2E Gaps (`F-15`):** 6 private internal workspace packages remain at `0.1.0` (while root, web, SDK, and `/api/v1/health` are `1.0.0-rc.1`), and no live browser Playwright E2E test suite is executed in the automated test run.

---

## 3. Conditions Required to Graduate from Local RC to Public Production (`v1.0.0`)

1. **Mitigate `DEP-01` / `F-14`:** Add an explicit byte-size cap (`<= 256 KB`) in `parseJsonBody()` / `parseOptionalJsonBody()` and complete the Zod 4 (`>=4.6.7`) upgrade across all 6 workspaces.
2. **Remediate `F-11`:** Add server-side session revocation (`jti` table or Redis session store) on `POST /api/v1/auth/logout`.
3. **Remediate `F-12` & `F-13`:** Migrate `crypto.scryptSync` to async `crypto.scrypt`; move Ed25519 signing keys to KMS/HSM with external WORM checkpoint anchoring; back rate limiters with Redis/PostgreSQL.
4. **Close `F-16` & `F-15`:** Add automated tests for `enforceAuthRateLimit` (`429`), HTTP security headers, and `dbTool.isEnabled` deactivation; align all workspace versions to `1.0.0`; add Playwright browser E2E smoke tests.
5. **Plan Next.js 16 Upgrade:** Schedule Next.js `16.5.1+` migration post-RC to clear the build-time `postcss@8.4.31` advisory rollup (`DEP-02`/`DEP-03`).

---

## 4. Explicit Non-Actions Confirmed

- No Git commit or tag was created in Phase 7.1.
- No push to `origin` was performed.
- No deployment, npm package publication, GitHub release, or production database modification was performed.
- Existing `mandate_ai` PostgreSQL database and all previous Phase 1–7 closure reports remain untouched.
