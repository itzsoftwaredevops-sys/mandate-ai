# MANDATE AI — Phase 7.2 Residual Risk Register (`v1.0.0-rc.2`)

**Date:** 2026-12-14  
**Classification Scope:** Residual items remaining after Phase 7.2 remediations (`F-14`, `DEP-01`, `F-04/05/07`, `F-11`, `F-12`, `F-16` resolved).

| ID | Risk | Severity | Category | Current Status | Local RC Disposition | Required Before Public Production |
| --- | --- | --- | --- | --- | --- | --- |
| **RR-01 (F-13a)** | Local filesystem Ed25519 signing key storage (`.mandate-keys/`) without external WORM checkpoint anchoring | MEDIUM | Deferred to pre-production | Implemented locally; KMS/HSM adapter designed | Acceptable for local RC / demo | Integrate KMS/HSM signer + S3/GCS Object Lock WORM anchor |
| **RR-02 (F-13b)** | In-memory rate-limit counters (`InMemoryRateLimitStore`) are single-node and reset on restart | MEDIUM | Deferred to pre-production | Implemented with bounded memory; `RateLimitStore` interface designed | Acceptable for single-node local RC | Back `RateLimitStore` with Redis or PostgreSQL |
| **RR-03 (DEP-02/03)** | `postcss@8.4.31` nested inside `next@15.5.29` (4 build-time CSS advisories; rolled up as `next` moderate) | LOW at runtime (HIGH in build-time audit) | Not applicable to runtime | Unresolved (requires semver-major Next.js 16.5.1+) | Acceptable (0 user CSS compiled at runtime) | Schedule Next.js 16 migration post-RC |
| **RR-04 (DEP-04..07)** | `deepmerge-ts@7.1.5` & `effect@3.21.0` inside `@prisma/config@6.19.3` / `prisma@6.19.3` CLI | LOW at runtime (HIGH in CLI audit) | Not applicable to runtime | Unresolved (Prisma CLI tooling only; 0 runtime imports) | Acceptable (never loaded in runtime bundles) | Upgrade Prisma CLI when patched upstream |
| **RR-05** | In-process synthetic sandbox tools (not OS/container/Wasm isolation) | MEDIUM (for real tools) | Designed / hackathon boundary | Synthetic fixture handlers only; no real financial/shell/DB ops | Acceptable for RC & Arena demo | Isolate real connectors in dedicated worker/container boundaries |
| **RR-06 (F-15)** | 6 private internal workspace packages (`@mandate/core`, `policy-engine`, `risk-engine`, `audit-engine`, `shared-types`, `test-fixtures`) remain `0.1.0` | LOW | Cosmetic / internal metadata | Root, `@mandate/web`, `@mandate/agent-sdk`, and `/api/v1/health` are `1.0.0-rc.2` | Acceptable (all 6 are `"private": true`) | Align to `1.0.0` at GA if desired |
