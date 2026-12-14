# MANDATE AI — Final RC-2 Residual Risk Register (`v1.0.0-rc.2`)

**Audit Date:** 2026-12-14  
**Classification Scope:** All residual risks verified as of Phase 7.3 final integrity gate.

| ID | Risk | Severity | Category | Status | Local RC Disposition | Required Before Public Production |
| --- | --- | --- | --- | --- | --- | --- |
| **RR-01 (`F-13a`)** | Local filesystem Ed25519 signing keys (`.mandate-keys/`) without external WORM checkpoint anchoring | MEDIUM | Deferred to pre-production | Local implementation verified; KMS/HSM adapter **Designed / Not Implemented** | Acceptable for local RC / demo | KMS/HSM signing + external WORM checkpoint anchoring |
| **RR-02 (`F-13b`)** | Single-node in-memory rate-limit counters (`InMemoryRateLimitStore`, auth/Arena/Gemini windows) reset on restart | MEDIUM | Deferred to pre-production | Bounded local implementation verified; `RateLimitStore` interface **Designed** | Acceptable for single-node local RC | Redis or PostgreSQL distributed `RateLimitStore` |
| **RR-03 (`DEP-02/03`)** | `postcss@8.4.31` nested inside `next@15.5.29` (4 build-time CSS advisories; rolled up as `next` moderate) | LOW at runtime (HIGH in build audit) | Not applicable to runtime | Unresolved (requires semver-major Next.js `16.5.1+`) | Acceptable (0 user CSS compiled at runtime) | Schedule Next.js 16 migration post-RC |
| **RR-04 (`DEP-04..07`)** | `deepmerge-ts@7.1.5` & `effect@3.21.0` inside `@prisma/config@6.19.3` / `prisma@6.19.3` CLI | LOW at runtime (HIGH in CLI audit) | Not applicable to runtime | Unresolved (Prisma CLI tooling only; 0 runtime imports) | Acceptable (never bundled in runtime) | Upgrade Prisma when patched upstream |
| **RR-05** | In-process synthetic sandbox tools (not OS/container/Wasm isolation) | MEDIUM (if real tools added) | Architectural boundary | Synthetic fixtures only; zero real financial/destructive ops | Acceptable for RC & Arena demo | Dedicated isolated worker/container boundary for real connectors |
| **RR-06 (`F-15`)** | 6 private internal workspace packages (`@mandate/core`, `policy-engine`, `risk-engine`, `audit-engine`, `shared-types`, `test-fixtures`) remain at `0.1.0` | LOW | Intentional internal workspace versioning | Root, `@mandate/web`, `@mandate/agent-sdk`, and `/api/v1/health` are `1.0.0-rc.2` | Acceptable (all 6 are `"private": true`) | Optional alignment at `1.0.0` GA |
| **RR-07** | Browser E2E suite covers 3 core journeys (live headers/`413`, Login->All Pages->Arena->Logout revocation, VIEWER RBAC) rather than exhaustive UI click-through of every CRUD form | LOW | Coverage scope | Core security lifecycle verified in Chrome; exhaustive approval/policy/drift/idempotency covered in 24 Vitest suites | Acceptable for local RC | Expand Playwright UI click-through specs post-RC |
