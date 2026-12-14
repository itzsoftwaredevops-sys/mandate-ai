# MANDATE AI — Phase 7.1 Secret Exposure Review (`v1.0.0-rc.1`)

**Audit Date:** 2026-12-14  
**Baseline Commit:** `a3511f4` (`main`)  
**Scope:** All 197 tracked files, all 10 reachable Git commits (`b581d6c`..`a3511f4`), `.gitignore` rules, `apps/web/.next/static/` client bundles (102 files), and `packages/agent-sdk/dist/` (12 files).  
**Safety Protocol:** No live secret values or `.env` contents were printed or recorded.

---

## 1. Git History & Tracked-File Scan Results

| Check | Scope | Result | Verdict |
| --- | --- | --- | --- |
| Sensitive filenames in current index (`git ls-files`) | 197 tracked files | `0` matches (`.env`, `*.pem`, `*.key`, `.mandate-keys/` absent; only `.env.example` tracked) | **PASS** |
| Sensitive filenames across full Git history (`git log --all --name-only`) | 197 unique historical paths across 10 commits | `0` matches (no `.env`, private keys, or `.mandate-keys/` ever committed) | **PASS** |
| Regex secret scan across all 10 commit diffs (`AIza...`, `sk-...`, `BEGIN PRIVATE KEY`, `mdt_ag_...`, `postgres://user:pass@`) | All added lines across 10 reachable commits | `4` pattern hits — **all 4 verified as benign test/documentation fixtures** (see table below) | **PASS** |
| `.gitignore` protection rules | `.env`, `.mandate-keys`, `*.pem`, `*.key` | All 4 rules present in `.gitignore` | **PASS** |

### Triage of Historical Pattern Matches (Zero Real Secrets)

| Commit | File | Matched Pattern | Verification & Classification |
| --- | --- | --- | --- |
| `a3511f4` | `packages/core/src/rc-verification.integration.test.ts` | `OPENAI_SK_KEY` (`sk-1234567890...`) | Benign synthetic test string asserting `sanitizeExplanationContext()` redacts `sk-` keys |
| `f1b4bd6` | `packages/core/src/gemini-advisor.test.ts` | `PRIVATE_KEY_PEM` | Benign synthetic PEM marker asserting `redactSensitivePatterns()` strips private keys |
| `f1b4bd6` | `PHASE_5_CLOSURE_REPORT.md` | `PRIVATE_KEY_PEM` | Documentation reference to PEM redaction capability |
| `b581d6c` | `.env.example` | `POSTGRES_URL_WITH_PASS` | Placeholder local dev template (`postgres:postgres@localhost:5432`) |

---

## 2. Client Bundle & SDK Distribution Scan Results

| Artifact Directory | Files Scanned | Forbidden Patterns Checked | Matches Found | Verdict |
| --- | ---: | --- | ---: | --- |
| `apps/web/.next/static/` | 102 | `GEMINI_API_KEY`, `AUTH_SESSION_SECRET`, `DATABASE_URL`, `BEGIN PRIVATE KEY`, `AIza...` | `0` | **PASS** |
| `packages/agent-sdk/dist/` | 12 | `GEMINI_API_KEY`, `AUTH_SESSION_SECRET`, `DATABASE_URL`, `BEGIN PRIVATE KEY`, `AIza...` | `0` | **PASS** |

---

## 3. Conclusion

- **Zero real secrets, API keys, private signing keys, session secrets, or live database credentials** exist in the current Git index, reachable Git history, Next.js client bundles, or `@mandate/agent-sdk` build artifacts.
- `GEMINI_API_KEY`, `AUTH_SESSION_SECRET`, `DATABASE_URL`, and Ed25519 private keys (`.mandate-keys/`) remain strictly server-side and ignored by Git.
- No credential rotation is required based on repository exposure.
