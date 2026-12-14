# MANDATE AI — RC-2 Reproducibility Report (`v1.0.0-rc.2`)

**Execution Date:** 2026-12-14  
**Environment Directly Verified:**
- **OS:** Windows x64 (`win32 x64`)
- **Node.js:** `v24.19.0`
- **npm:** `11.17.0`
- **PostgreSQL:** `19.0` (`localhost:5432`, `mandate_ai` preserved; disposable DBs created/dropped for benchmarks)
- **Browser:** Local Google Chrome (headless Playwright channel)

---

## Directly Executed Reproducibility Commands (Phase 7.3)

| # | Command | Exit Code | Direct Observed Result |
| --- | --- | ---: | --- |
| 1 | `npm ls zod --all` | `0` | `zod@4.6.7` deduped across all 6 workspaces (`0` Zod 3 copies) |
| 2 | `npm audit --omit=dev` | `1` *(advisories present)* | `0 critical`, `5 high`, `1 moderate` — **zero identified runtime-reachable production advisories**; remaining advisories are documented (`postcss` under Next 15, Prisma CLI) and require continued supply-chain monitoring |
| 3 | `npm run db:validate` | `0` | `packages/core/prisma/schema.prisma` valid |
| 4 | `npx prisma migrate status --schema=packages/core/prisma/schema.prisma` | `0` | `6 migrations found`, `Database schema is up to date!` on `mandate_ai` |
| 5 | `npm run test` | `0` | **24/24 test files, 65/65 tests passed** (includes offline Ed25519 CLI subprocess, RC-01..RC-15, 10 Arena scenarios, F-14, F-11, F-12, F-13, F-04/05/07) |
| 6 | `npm run typecheck` | `0` | All 8 workspaces passed `tsc --noEmit` |
| 7 | `npm run lint` | `0` | `✔ No ESLint warnings or errors` |
| 8 | `npm run build` | `0` | Next.js 15.5.29 production build (50 `/api/v1/*` routes + 10 UI pages) + `@mandate/agent-sdk@1.0.0-rc.2` |
| 9 | `npx playwright test` | `0` | **3/3 live Chrome browser E2E tests passed (15.5s)** against `next start` on `127.0.0.1:3005` |
| 10 | `npx tsx scripts/benchmark-rc2.ts` *(executed in Phase 7.2 against disposable DB)* | `0` | All 6 migrations applied from scratch on `mandate_ai_bench_rc2_1797231237370`, 9/9 metrics `0` errors, disposable DB dropped cleanly |

---

## Known Environmental Dependencies

- Local PostgreSQL (`DATABASE_URL` in gitignored `.env`) is required for the 8 live PostgreSQL integration suites, benchmarks, and Playwright E2E.
- Local Google Chrome (`channel: "chrome"`) is used by `playwright.config.ts` (avoids downloading a separate 314 MiB Chromium zip on Windows).
- `GEMINI_API_KEY` is **not** required; Gemini degrades gracefully to `UNAVAILABLE` without affecting deterministic authorization.
