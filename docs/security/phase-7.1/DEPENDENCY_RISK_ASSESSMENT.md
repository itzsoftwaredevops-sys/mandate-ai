# MANDATE AI — Phase 7.1 Dependency Risk Assessment (`v1.0.0-rc.1`)

**Audit Date:** 2026-12-14  
**Baseline Commit:** `a3511f4` (`main`)  
**Command Executed:** `npm audit --omit=dev --json` and `npm ls next postcss zod prisma @prisma/config effect deepmerge-ts --all`  
**Audit Summary:** `0 critical`, `6 high`, `1 moderate` (`7` total entries across `3` underlying root-cause packages: `zod`, `postcss` nested inside `next`, and `prisma`/`@prisma/config` transitive CLI tooling).

---

## Summary Table

| Finding ID | Package (Installed) | Advisory ID(s) | Severity | Exposure Classification | Reachable at Runtime? | Final Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| **DEP-01** | `zod@3.25.76` (direct) | `GHSA-mrhx-c7xc-m3w5` | HIGH (CVSS 7.5) | Runtime (API, Policy, Gateway, SDK) | **YES** (partially mitigated) | **ACCEPTABLE FOR LOCAL RC ONLY** (upgrade to Zod 4 + global body byte limit before public deployment) |
| **DEP-02** | `postcss@8.4.31` (nested under `next@15.5.29`) | `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` | HIGH (CVSS 7.5 max) | Build-time CSS pipeline only | **NO** (never parses user CSS at runtime) | **NOT APPLICABLE TO RUNTIME** (resolved on Next 16 migration) |
| **DEP-03** | `next@15.5.29` (direct) | Transitive rollup of `postcss@8.4.31` | MODERATE | Build-time CSS rollup only | **NO** | **NOT APPLICABLE TO RUNTIME** (resolved on Next 16 migration) |
| **DEP-04** | `deepmerge-ts@7.1.5` (via `@prisma/config@6.19.3`) | `GHSA-ggr8-5vv4-36mx` | HIGH (CWE-674) | Prisma CLI / config tooling only | **NO** (0 references in `.next/static` or SDK `dist`) | **NOT APPLICABLE TO RUNTIME** |
| **DEP-05** | `effect@3.21.0` (via `@prisma/config@6.19.3`) | `GHSA-7589-6fvf-x4pw` | HIGH (CWE-1333) | Prisma CLI / config tooling only | **NO** (0 references in `.next/static` or SDK `dist`) | **NOT APPLICABLE TO RUNTIME** |
| **DEP-06** | `@prisma/config@6.19.3` (via `prisma@6.19.3`) | Transitive rollup of `deepmerge-ts` + `effect` | HIGH | Prisma CLI / config tooling only | **NO** | **NOT APPLICABLE TO RUNTIME** |
| **DEP-07** | `prisma@6.19.3` (peer/dev via `@prisma/client@6.19.3`) | Transitive rollup of `@prisma/config` | HIGH | Prisma CLI migration/generate only | **NO** (`@prisma/client` runtime does not execute CLI) | **NOT APPLICABLE TO RUNTIME** |

---

## Detailed Advisory Entries

### DEP-01 — `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`)
- **Finding ID:** `DEP-01`
- **Package & Version:** `zod@3.25.76` (direct dependency in `@mandate/web`, `@mandate/core`, `@mandate/policy-engine`, `@mandate/risk-engine`, `@mandate/shared-types`, `@mandate/agent-sdk`)
- **Advisory Identifier:** `GHSA-mrhx-c7xc-m3w5` (CWE-770, CVSS 7.5) — *Zod can exhaust memory while validating oversized constrained collections*
- **Vulnerable Range / Patched Version:** `<4.6.6` / patched in `4.6.7` (`isSemVerMajor: true`)
- **Severity:** HIGH
- **Exposure Classification:** Direct production runtime dependency (server API routes, policy evaluator, ActionGateway, and `@mandate/agent-sdk` bundle).
- **Reachability Assessment:** **Directly reachable at runtime.** Every `/api/v1/*` JSON endpoint parses request bodies with Zod schemas.
- **Exploitability Assessment:** Moderate for local RC; High if publicly exposed without reverse-proxy body limits. An attacker sending an oversized JSON payload containing deeply constrained arrays/sets could trigger elevated memory allocation during Zod validation.
- **Existing Controls:**
  - `ActionGateway` and `PolicyEngine` enforce explicit payload byte-size caps (64 KB / 128 KB) and nesting-depth caps before evaluation.
  - Authentication endpoints enforce per-IP rate limiting (`20/min`), and agent endpoints require authenticated credentials + per-agent rate limits.
  - **Gap Identified in Phase 7.1:** `parseJsonBody()` in `apps/web/src/lib/api-helpers.ts` calls `request.json()` without an explicit global byte-size guard before Zod validation on general authenticated routes.
- **Remediation Options:**
  1. **Short-term (pre-public-deployment):** Add an explicit byte-size cap (e.g. `256 KB`) in `parseJsonBody()` / `parseOptionalJsonBody()` and configure reverse-proxy `client_max_body_size`.
  2. **Permanent:** Upgrade `zod` across all 6 workspaces to `^4.6.7` (requires breaking-change migration of `.flatten()`, `z.record()`, and error-formatting helpers).
- **Residual Risk:** Memory exhaustion DoS on authenticated endpoints if exposed directly to untrusted public internet traffic without body-size limits.
- **Release Impact:** Acceptable for local RC (`v1.0.0-rc.1`) only; **must be mitigated before any public deployment**.
- **Final Disposition:** **ACCEPTABLE FOR LOCAL RC ONLY**

---

### DEP-02 & DEP-03 — `postcss@8.4.31` (nested inside `next@15.5.29`) & `next@15.5.29`
- **Finding ID:** `DEP-02` (`postcss`), `DEP-03` (`next`)
- **Package & Version:** `node_modules/next/node_modules/postcss@8.4.31` (nested transitive under direct dependency `next@15.5.29`). Note: top-level `postcss@8.5.35` used by Tailwind/Autoprefixer is **already patched**.
- **Advisory Identifiers:**
  - `GHSA-qx2v-qp2m-jg93` (MODERATE, CVSS 6.1, CWE-79, `<8.5.10`): XSS via unescaped `</style>` in CSS stringify output
  - `GHSA-6g55-p6wh-862q` (HIGH, CVSS 7.5, CWE-22/CWE-200, `<=8.5.11`): Arbitrary file read via attacker-controlled `sourceMappingURL`
  - `GHSA-fxqj-rqcc-2cmp` (MODERATE, CWE-22/CWE-200, `<=8.5.22`): Incomplete fix of `GHSA-6g55-p6wh-862q`
  - `GHSA-r28c-9q8g-f849` (HIGH, CVSS 7.5, CWE-22, `<=8.5.17`): Path traversal in previous source map auto-loading
- **Vulnerable Range / Patched Version:** `postcss <=8.5.22`; npm reports fix via `next@16.5.1` (`isSemVerMajor: true`).
- **Severity:** HIGH (`postcss`), MODERATE (`next` rollup)
- **Exposure Classification:** Build-time CSS compilation inside Next.js only. Not included in client JS bundles or `@mandate/agent-sdk`.
- **Reachability Assessment:** **Not reachable by application users at runtime.** MANDATE AI compiles only trusted first-party CSS (`apps/web/src/app/globals.css`) during `next build`; no user-controlled CSS or source maps are ever passed to PostCSS.
- **Exploitability Assessment:** Negligible in MANDATE AI's threat model (requires attacker-controlled CSS input to the build pipeline).
- **Existing Controls:** Trusted repository CSS only; no runtime CSS compiler exposed.
- **Remediation Options:** Upgrade to Next.js 16.5.1+ post-RC (semver-major framework migration; high regression cost during RC freeze).
- **Residual Risk:** Low / build-time only.
- **Release Impact:** Does not block local RC `v1.0.0-rc.1`.
- **Final Disposition:** **NOT APPLICABLE TO RUNTIME**

---

### DEP-04, DEP-05, DEP-06, DEP-07 — `deepmerge-ts@7.1.5`, `effect@3.21.0`, `@prisma/config@6.19.3`, `prisma@6.19.3`
- **Finding IDs:** `DEP-04` (`deepmerge-ts`), `DEP-05` (`effect`), `DEP-06` (`@prisma/config`), `DEP-07` (`prisma`)
- **Dependency Chain:** `@mandate/core` -> `@prisma/client@6.19.3` (peer/hoisted) & `devDependencies.prisma@6.19.3` -> `@prisma/config@6.19.3` -> `deepmerge-ts@7.1.5` & `effect@3.21.0`.
- **Advisory Identifiers:**
  - `GHSA-ggr8-5vv4-36mx` (HIGH, CWE-674): `deepmerge-ts <8.0.0` stack exhaustion when merging recursive object graphs.
  - `GHSA-7589-6fvf-x4pw` (HIGH, CWE-1333): `effect <=3.22.0` ReDoS in `Schema.TemplateLiteral` compiled regex.
- **Severity:** HIGH (all 4 entries stem from these 2 transitive Prisma CLI packages).
- **Exposure Classification:** Prisma CLI (`prisma validate`, `prisma migrate`, `prisma generate`) only. Verified by bundle scan: `0` occurrences of `@prisma/config`, `deepmerge-ts`, or `Schema.TemplateLiteral` in `apps/web/.next/static/` (102 files) or `packages/agent-sdk/dist/` (12 files). Note that `prisma` is already declared in `devDependencies` of `packages/core/package.json`; npm reports it in `--omit=dev` solely because `@prisma/client@6.19.3` references it as a peer dependency in the lockfile.
- **Reachability Assessment:** **Not reachable at runtime.** Neither Next.js route handlers nor `@prisma/client` query execution invoke `@prisma/config`, `deepmerge-ts`, or `effect`.
- **Exploitability Assessment:** Negligible (local CLI tooling reading developer-controlled `schema.prisma`).
- **Existing Controls:** Prisma CLI is never exposed over HTTP or invoked with untrusted user input.
- **Remediation Options:** Upgrade Prisma to a patched release (`prisma@8+` or patched `6.x`/`7.x` once `@prisma/config` bumps `deepmerge-ts`/`effect`) post-RC.
- **Residual Risk:** Negligible at runtime.
- **Release Impact:** Does not block local RC `v1.0.0-rc.1`.
- **Final Disposition:** **NOT APPLICABLE TO RUNTIME**
