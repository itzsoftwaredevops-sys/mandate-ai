# MANDATE AI — Release Candidate Checklist (`v1.0.0-rc.1`)

- [x] Baseline commit `ee2947c` verified on `main` prior to Phase 7 hardening.
- [x] Independent Security Reviewer subagent audit completed; all 7 HIGH and 3 MEDIUM code findings remediated with regression tests.
- [x] Zero unresolved CRITICAL or HIGH security findings in application code.
- [x] Version metadata aligned to `1.0.0-rc.1` (`package.json`, `apps/web/package.json`, `packages/agent-sdk/package.json`, `/api/v1/health`).
- [x] All 5 Prisma migrations verified from scratch on disposable PostgreSQL DB (`mandate_ai_rc_verify`) and verified up to date on `mandate_ai` without resetting.
- [x] Local performance benchmarks executed and documented in `PERFORMANCE_BENCHMARK_REPORT.md`.
- [x] Dependency audit (`npm audit --omit=dev`) and Git tracked-file secret scan completed (0 leaked secrets; `.env`, `.mandate-keys/`, `*.pem` gitignored).
- [x] All quality gates passed (`db:validate`, `test`, `typecheck`, `lint`, `build`, SDK build).
- [x] Intended local Git tag documented (`v1.0.0-rc.1`); no unauthorized push, deploy, or npm publish performed.
