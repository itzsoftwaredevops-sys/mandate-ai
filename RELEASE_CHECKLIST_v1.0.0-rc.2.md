# MANDATE AI — Release Candidate Checklist (`v1.0.0-rc.2`)

- [x] Baseline commit `a3511f4` verified on `main`; all 6 Phase 7.1 audit documents preserved untouched.
- [x] `F-14` fixed: centralized bounded stream-reading JSON body parser (`256 KiB`, `413`/`415`/`400`) verified by unit and live HTTP tests.
- [x] `DEP-01` fixed: upgraded `zod` to `4.6.7` across all 6 workspaces (`0` runtime-reachable production advisories in `npm audit --omit=dev`).
- [x] `F-04`, `F-05`, `F-07`, and `F-01 isEnabled` covered by dedicated automated regression assertions.
- [x] `F-11` fixed: additive `user_sessions` migration applied to `mandate_ai` without reset; server-side logout revocation verified in PostgreSQL and live Chrome E2E.
- [x] `F-12` fixed: async `crypto.scrypt` verified for sync-hash compatibility and event-loop responsiveness under concurrency.
- [x] `F-13` architected: `RateLimitStore` interface + bounded `InMemoryRateLimitStore` implemented; KMS/HSM & distributed rate-limiting architectures documented.
- [x] `F-16` fixed: reproducible disposable-DB benchmark suite (`scripts/benchmark-rc2.ts`) executed (`0` errors across all 9 metrics) and live Playwright Chrome E2E suite executed.
- [x] Version metadata updated to `1.0.0-rc.2` (`package.json`, `apps/web/package.json`, `packages/agent-sdk/package.json`, `/api/v1/health`).
- [x] All quality gates executed and passed (`db:validate`, `prisma migrate status`, `test`, `typecheck`, `lint`, `build`, SDK build, Playwright E2E, secret scan).
- [x] No unauthorized commit, tag, push, deployment, npm publish, or GitHub release performed.
