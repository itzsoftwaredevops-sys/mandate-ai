# MANDATE AI — Phase 7.2 Security Remediation Report (`v1.0.0-rc.2`)

**Date:** 2026-12-14  
**Baseline Reviewed:** `a3511f4` (`v1.0.0-rc.1`)  
**Target Release:** `v1.0.0-rc.2`

---

## 1. Executive Summary

Phase 7.2 resolved all six priority security and reliability items identified by Phase 7.1:

1. **`F-14` (FIXED & VERIFIED):** Added a centralized, bounded stream-reading HTTP JSON body parser (`DEFAULT_MAX_JSON_BODY_BYTES = 262_144` / 256 KiB) in `apps/web/src/lib/api-helpers.ts` that counts actual UTF-8 bytes, cancels overflowing streams immediately, enforces limits even with missing/forged `Content-Length`, returns `413 PAYLOAD_TOO_LARGE` / `415 UNSUPPORTED_MEDIA_TYPE` / `400 INVALID_JSON`, and never leaks body content.
2. **`DEP-01` (FIXED & VERIFIED):** Upgraded `zod` from `3.25.76` to `4.6.7` across all 6 workspaces (`@mandate/web`, `@mandate/core`, `@mandate/policy-engine`, `@mandate/risk-engine`, `@mandate/shared-types`, `@mandate/agent-sdk`), completely eliminating `GHSA-mrhx-c7xc-m3w5` (HIGH, CVSS 7.5). `npm audit --omit=dev` now has **0 runtime-reachable vulnerabilities** (only build-time `postcss` under Next 15 and CLI-only `prisma`/`@prisma/config` advisories remain).
3. **`F-04`, `F-05`, `F-07`, `F-01 isEnabled` (VERIFIED):** Added dedicated automated unit, live PostgreSQL, and live over-the-wire HTTP regression tests covering module singletons, HTTP security headers, `429 AUTH_RATE_LIMITED` + `Retry-After` + window reset, and disabled database tool rejection (`409 TOOL_DEACTIVATED`).
4. **`F-11` (FIXED & VERIFIED):** Implemented database-backed revocable `v2` sessions (`user_sessions` table via additive migration `20261214074500_phase7_2_revocable_sessions`), SHA-256 `tokenHash` storage (no raw tokens in DB), server-side revocation on `POST /api/v1/auth/logout`, independent concurrent sessions, legacy `v1` token invalidation, and `Cache-Control: no-store`.
5. **`F-12` (FIXED & VERIFIED):** Migrated `IdentityService` password and credential hashing/verification to asynchronous `crypto.scrypt` (`hashSecretAsync`, `verifySecretAsync`, `generateCredentialTokenAsync`), maintaining 100% hash-format compatibility with seeded accounts while keeping the Node.js event loop responsive under concurrent auth.
6. **`F-13` (ARCHITECTED):** Defined provider-neutral `RateLimitStore` (`packages/core/src/rate-limit.ts`) with bounded `InMemoryRateLimitStore`, verified `AuditKeyProvider` isolation, and documented production KMS/HSM and distributed rate-limiting architectures in `docs/security/phase-7.2/`.

---

## 2. Detailed Logs

- Remediation Log: [docs/security/phase-7.2/REMEDIATION_LOG.md](docs/security/phase-7.2/REMEDIATION_LOG.md)
- Residual Risk Register: [docs/security/phase-7.2/RESIDUAL_RISK_REGISTER.md](docs/security/phase-7.2/RESIDUAL_RISK_REGISTER.md)
- Session Security Design: [docs/security/phase-7.2/SESSION_SECURITY.md](docs/security/phase-7.2/SESSION_SECURITY.md)
- Production Signing Architecture: [docs/security/phase-7.2/PRODUCTION_SIGNING_ARCHITECTURE.md](docs/security/phase-7.2/PRODUCTION_SIGNING_ARCHITECTURE.md)
- Distributed Rate Limiting: [docs/security/phase-7.2/DISTRIBUTED_RATE_LIMITING.md](docs/security/phase-7.2/DISTRIBUTED_RATE_LIMITING.md)
