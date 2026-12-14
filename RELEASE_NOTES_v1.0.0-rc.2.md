# MANDATE AI — Release Notes (`v1.0.0-rc.2`)

**Status:** Locally Verified Release Candidate (not publicly deployed, not published to npm).  
**Baseline Upgraded From:** `v1.0.0-rc.1` (`a3511f4`)  
**Tagline:** *Every AI action must earn permission.*

## Security & Reliability Remediations in `v1.0.0-rc.2`
- **Global HTTP Request-Body Limit (`F-14`):** Added bounded stream-reading JSON parser (`DEFAULT_MAX_JSON_BODY_BYTES = 262_144` / 256 KiB) with UTF-8 byte counting, early stream cancellation, `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`, `400 INVALID_JSON`, and protection against missing or forged `Content-Length`.
- **Zod 4 Security Upgrade (`DEP-01`):** Upgraded `zod` from `3.25.76` to `4.6.7` across all 6 workspaces, resolving `GHSA-mrhx-c7xc-m3w5` (HIGH, CVSS 7.5). Production runtime dependencies now have **0 reachable advisories**.
- **Database-Backed Revocable Human Sessions (`F-11`):** Added additive `user_sessions` table (`20261214074500_phase7_2_revocable_sessions`), `v2` CSPRNG `jti` tokens, SHA-256 `tokenHash` persistence, server-side revocation on `POST /api/v1/auth/logout`, independent concurrent sessions, legacy `v1` invalidation, and `Cache-Control: no-store`.
- **Asynchronous Password & Credential Hashing (`F-12`):** Migrated `IdentityService` from synchronous `scryptSync` to async `crypto.scrypt` (`hashSecretAsync`, `verifySecretAsync`, `generateCredentialTokenAsync`) with 100% compatibility with existing seeded hashes.
- **Provider-Neutral Architecture Interfaces (`F-13`):** Added bounded `RateLimitStore` / `InMemoryRateLimitStore` (`packages/core/src/rate-limit.ts`) and documented production KMS/HSM signing and distributed rate-limiting designs.
- **Reproducible Benchmarks & Live Browser E2E (`F-16`):** Added `scripts/benchmark-rc2.ts` (disposable PostgreSQL DB, 9 metrics, warm-up + p50/p95/p99/throughput) and Playwright Chrome E2E suite (`e2e/trust-lifecycle.spec.ts`).
- **Expanded Security Regression Coverage (`F-04`, `F-05`, `F-07`, `F-01 isEnabled`):** Added dedicated automated tests for singletons, live HTTP security headers, `429 AUTH_RATE_LIMITED` + `Retry-After`, and disabled DB tool rejection (`409 TOOL_DEACTIVATED`).

## Remaining Pre-Production Boundaries
- Local `.mandate-keys/` Ed25519 signing storage and single-node `InMemoryRateLimitStore` are for local/single-node RC execution only; public production requires KMS/HSM + WORM checkpoint anchoring and Redis/PostgreSQL rate limiting.
- Build-time `postcss@8.4.31` (nested under Next 15) and CLI-only `prisma`/`@prisma/config` advisories are non-reachable at runtime; scheduled for post-RC Next 16 / Prisma major upgrades.
- Sandbox tools remain in-process synthetic handlers (no real financial transfers or destructive operations).
