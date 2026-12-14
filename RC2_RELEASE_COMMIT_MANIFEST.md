# MANDATE AI — Proposed Release Commit Manifest (`v1.0.0-rc.2`)

**Proposed Commit Message:** `chore: finalize MANDATE AI v1.0.0-rc.2 release candidate`  
**Status:** **NOT COMMITTED / NOT STAGED** — Awaiting explicit user authorization.

---

## Exact Proposed File Manifest (Grouped by Classification)

### 1. REQUIRED RELEASE SOURCE
- `apps/web/src/lib/api-helpers.ts` *(F-14 bounded stream JSON parser, F-07 Retry-After & bounded buckets)*
- `apps/web/src/app/api/v1/auth/login/route.ts` *(Cache-Control: no-store)*
- `apps/web/src/app/api/v1/auth/logout/route.ts` *(F-11 server-side session revocation + Cache-Control: no-store)*
- `apps/web/src/app/api/v1/auth/me/route.ts` *(Cache-Control: no-store)*
- `apps/web/src/app/api/v1/auth/register/route.ts` *(Cache-Control: no-store)*
- `apps/web/src/app/api/v1/health/route.ts` *(version `1.0.0-rc.2`)*
- `packages/core/src/crypto.ts` *(F-12 async `crypto.scrypt`)*
- `packages/core/src/session.ts` *(F-11 `v2` CSPRNG `jti` + `hashSessionToken` + legacy `v1` invalidation)*
- `packages/core/src/identity-store.ts` *(F-11 `UserSession` Prisma & in-memory store methods)*
- `packages/core/src/identity-service.ts` *(F-11 revocable session lifecycle + F-12 async `scrypt`)*
- `packages/core/src/rate-limit.ts` *(F-13 provider-neutral `RateLimitStore` + bounded `InMemoryRateLimitStore`)*
- `packages/core/src/index.ts` *(export `./rate-limit`)*
- `packages/core/src/arena-service.ts` *(DEP-01 Zod 4 `z.record(z.string(), z.unknown())`)*
- `packages/agent-sdk/src/client.ts` *(DEP-01 Zod 4 `z.record(z.string(), z.unknown())`)*
- `packages/shared-types/src/actions.ts` *(DEP-01 Zod 4 `z.record(z.string(), z.unknown())`)*
- `packages/shared-types/src/policy.ts` *(DEP-01 Zod 4 `z.record(z.string(), z.unknown())`)*
- `packages/shared-types/src/schemas.ts` *(DEP-01 Zod 4 `z.record(z.string(), z.unknown())`)*

### 2. REQUIRED MIGRATION
- `packages/core/prisma/schema.prisma` *(additive `UserSession` model)*
- `packages/core/prisma/migrations/20261214074500_phase7_2_revocable_sessions/migration.sql` *(additive `user_sessions` DDL)*

### 3. REQUIRED TEST
- `apps/web/src/lib/api-helpers.test.ts` *(F-14, F-04, F-05, F-07 unit tests)*
- `packages/core/src/crypto.test.ts` *(F-12 async `scrypt` & event-loop tests)*
- `packages/core/src/phase7-2-security.integration.test.ts` *(F-11 live PG sessions, F-01 `isEnabled`, F-13 `RateLimitStore`)*
- `e2e/trust-lifecycle.spec.ts` *(Playwright live Chrome E2E suite)*

### 4. REQUIRED CONFIGURATION
- `.gitignore` *(ignore `test-results/`, `playwright-report/`)*
- `playwright.config.ts` *(Playwright local Chrome + production `webServer` config)*
- `package.json` *(`1.0.0-rc.2` + `@playwright/test` devDependency)*
- `package-lock.json` *(Zod `4.6.7`, `@playwright/test`, aligned `1.0.0-rc.2` workspace versions)*
- `apps/web/package.json` *(`1.0.0-rc.2`, `zod@^4.6.7`)*
- `packages/agent-sdk/package.json` *(`1.0.0-rc.2`, `zod@^4.6.7`)*
- `packages/core/package.json` *(`zod@^4.6.7`)*
- `packages/policy-engine/package.json` *(`zod@^4.6.7`)*
- `packages/risk-engine/package.json` *(`zod@^4.6.7`)*
- `packages/shared-types/package.json` *(`zod@^4.6.7`)*

### 5. OPTIONAL TOOLING (Recommended to Include for Reproducibility)
- `scripts/benchmark-rc2.ts` *(reproducible disposable-DB benchmark harness)*

### 6. REQUIRED DOCUMENTATION
- Updated: `README.md`, `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/API.md`, `docs/SDK_INTEGRATION.md`, `docs/DEMO_RUNBOOK.md`
- Phase 7.1 Audit Archive (preserved untouched): `PHASE_7_1_CLOSURE_REPORT.md`, `docs/security/phase-7.1/DEPENDENCY_RISK_ASSESSMENT.md`, `docs/security/phase-7.1/FINAL_RELEASE_EVIDENCE_MATRIX.md`, `docs/security/phase-7.1/RELEASE_AUTHORIZATION_RECOMMENDATION.md`, `docs/security/phase-7.1/RESIDUAL_FINDINGS.md`, `docs/security/phase-7.1/SECRET_EXPOSURE_REVIEW.md`
- Phase 7.2 Reports (preserved untouched): `PHASE_7_2_CLOSURE_REPORT.md`, `SECURITY_REMEDIATION_REPORT_v1.0.0-rc.2.md`, `PERFORMANCE_BENCHMARK_REPORT_v1.0.0-rc.2.md`, `BROWSER_E2E_REPORT_v1.0.0-rc.2.md`, `RELEASE_NOTES_v1.0.0-rc.2.md`, `RELEASE_CHECKLIST_v1.0.0-rc.2.md`, `docs/security/phase-7.2/DISTRIBUTED_RATE_LIMITING.md`, `docs/security/phase-7.2/PRODUCTION_SIGNING_ARCHITECTURE.md`, `docs/security/phase-7.2/REMEDIATION_LOG.md`, `docs/security/phase-7.2/RESIDUAL_RISK_REGISTER.md`, `docs/security/phase-7.2/SESSION_SECURITY.md`
- Phase 7.3 Reports: `PHASE_7_3_CLOSURE_REPORT.md`, `FINAL_RC2_INTEGRITY_REPORT.md`, `RC2_SOURCE_TO_EVIDENCE_MATRIX.md`, `RC2_REPRODUCIBILITY_REPORT.md`, `RC2_RELEASE_COMMIT_MANIFEST.md`, `RC2_FINAL_RESIDUAL_RISK_REGISTER.md`, `RC2_RELEASE_AUTHORIZATION_RECOMMENDATION.md`

### 7. UNRELATED / SENSITIVE / GENERATED ARTIFACTS
- **None.** `.env`, `.mandate-keys/`, `*.pem`, `*.key`, `.next/`, `test-results/`, and `playwright-report/` are all excluded by `.gitignore`.
