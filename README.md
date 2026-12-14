# MANDATE AI (`v1.0.0-rc.1`)

**The Trust & Control Plane for Autonomous AI Agents.**  
*Every AI action must earn permission.*

---

## 1. What MANDATE AI Is & The Problem It Solves

Autonomous AI agents invoke tools—database queries, CRM exports, support tickets, and financial transfers—at machine speed. Prompt instructions alone are not a security boundary: prompt injection, hallucinated parameters, over-privileged credentials, or runaway loops can trigger irreversible actions.

**MANDATE AI** sits between autonomous AI agents and their tools as a deterministic **Trust & Control Plane** that:
1. Authenticates agents using salted, revocable credentials (`mdt_ag_*`).
2. Evaluates every proposed action through a **deterministic constrained JSON policy engine** (deny-by-default; explicit `DENY` always wins; AI never authorizes its own actions).
3. Calculates transparent, reproducible **0–100 deterministic risk scores**.
4. Enforces **cryptographically bound human-in-the-loop approvals** (bound to tenant, agent, tool, canonical SHA-256 payload hash, active policy set, and live expiry).
5. Executes only explicitly registered **synthetic sandbox tools** through the `ActionGateway` with DB-backed idempotency and rate limits.
6. Records **append-only SHA-256 hash-chained audit events** anchored by **Ed25519 signed checkpoints** verifiable completely offline.
7. Optionally explains decisions using **Gemini (`@google/genai`) strictly as an advisory layer**.

---

## 2. Architecture & Stack

Modular monolith using npm workspaces:
- `apps/web` — Next.js 15 App Router UI (`/dashboard`, `/arena`, `/agents`, `/policies`, `/approvals`, `/actions`, `/audit`, `/login`) + 50 versioned `/api/v1/*` endpoints
- `packages/shared-types` — Strict Zod schemas and deterministic canonical JSON / SHA-256 helpers
- `packages/core` — Prisma PostgreSQL 16/19 schema (5 additive migrations), `IdentityService`, `PolicyService`, `ActionGateway`, `SandboxToolRegistry`, `ApprovalService`, `AuditService`, `GeminiAdvisorService`, `DashboardService`, `ArenaService`
- `packages/policy-engine` — Pure deterministic policy DSL validator & evaluator (zero `eval`/JS execution)
- `packages/risk-engine` — Pure 0–100 weighted risk engine with conservative missing-factor fallbacks
- `packages/audit-engine` — SHA-256 hash chain, Ed25519 checkpoint signing/verification, and offline CLI verifier
- `packages/agent-sdk` — Buildable TypeScript SDK (`MandateClient`) with typed errors, credential redaction, and safe idempotent retries
- `packages/test-fixtures` — Shared deterministic demo policy and scenario fixtures

---

## 3. Local Setup & Environment Configuration

1. **Prerequisites:** Node.js >= 20, npm >= 10, local PostgreSQL (16+ or Docker `docker compose up -d`).
2. **Environment:**
   ```bash
   cp .env.example .env
   ```
   Configure `DATABASE_URL`, `AUTH_SESSION_SECRET` (>= 32 chars), and `AUDIT_CHECKPOINT_HMAC_SECRET`.
   - `GEMINI_API_KEY` is **optional** (the platform works completely without it; advisory explanations degrade cleanly to `UNAVAILABLE`).
   - Ed25519 audit signing keys can be supplied via `AUDIT_ED25519_PRIVATE_KEY_PEM` / `AUDIT_ED25519_PUBLIC_KEY_PEM` or auto-generated locally in `.mandate-keys/` (gitignored).
3. **Install & Initialize Database:**
   ```bash
   npm install
   npm run db:generate
   npx prisma migrate deploy --schema=packages/core/prisma/schema.prisma
   npm run db:seed
   ```
4. **Run Tests & Quality Gates:**
   ```bash
   npm run db:validate
   npm run test
   npm run typecheck
   npm run lint
   npm run build
   ```
5. **Run the Application:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000/login` (demo credentials documented in [docs/DEMO_RUNBOOK.md](docs/DEMO_RUNBOOK.md)).

---

## 4. Running MANDATE Arena, SDK & Offline Audit Verification

- **MANDATE Arena:** Sign in and open `http://localhost:3000/arena` to execute 10 live adversarial scenarios (unauthorized DB deletion, simulated high-value payment, restricted PII export, prompt injection, replay/payload swap, privilege escalation, human approval challenge, revoked credential, policy drift, and audit tampering).
- **Developer SDK:** See [packages/agent-sdk/README.md](packages/agent-sdk/README.md) and [docs/SDK_INTEGRATION.md](docs/SDK_INTEGRATION.md).
- **Offline Audit Verification (Zero DB / Zero Private Key):**
  ```bash
  npm run audit:verify-file -- ./mandate-audit-evidence.json
  ```

---

## 5. Honest Security Limitations (`v1.0.0-rc.1`)

MANDATE AI `v1.0.0-rc.1` is a **locally verified release candidate**—not a publicly certified production deployment:
- **Key Management:** Local `.mandate-keys/` Ed25519 storage is for development only; production requires KMS/HSM-backed signing and external WORM checkpoint anchoring.
- **Sandbox Isolation:** Built-in tools run in-process on synthetic fixtures with bounded timeouts (no OS/container/Wasm isolation).
- **Rate Limiting & Sessions:** Auth/agent/Arena/Gemini rate-limit windows are in-memory (single-node); stateless 12h sessions rely on cookie clearing on logout until backed by a server-side session store.
- **Dependencies:** `npm audit --omit=dev` has 0 critical production advisories and known semver-major advisories in Next 15 / Zod 3 tracked for post-RC upgrade.

See [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md), [INDEPENDENT_VERIFICATION_REPORT.md](INDEPENDENT_VERIFICATION_REPORT.md), [PERFORMANCE_BENCHMARK_REPORT.md](PERFORMANCE_BENCHMARK_REPORT.md), and [PHASE_7_CLOSURE_REPORT.md](PHASE_7_CLOSURE_REPORT.md).


## Phase 7.2 Updates (`v1.0.0-rc.2`)
- **Revocable Sessions (`F-11`):** Human sessions now persist SHA-256 `tokenHash` rows in `user_sessions` (migration `20261214074500_phase7_2_revocable_sessions`); `POST /api/v1/auth/logout` revokes sessions server-side and legacy `v1` tokens are invalidated.
- **Global HTTP Request-Body Limit (`F-14`):** `parseJsonBody()` enforces a bounded `256 KiB` UTF-8 stream limit (`413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`, `400 INVALID_JSON`).
- **Zod 4.6.7 (`DEP-01`):** Upgraded `zod` across all 6 workspaces (`0` runtime-reachable advisories in `npm audit --omit=dev`).
- **Async `scrypt` (`F-12`) & Provider Interfaces (`F-13`):** Password and credential hashing uses non-blocking `crypto.scrypt`; `RateLimitStore` interface added in `packages/core/src/rate-limit.ts`.
- **Reproducible Benchmarks & Browser E2E (`F-16`):** Run `npx tsx scripts/benchmark-rc2.ts` and `npx playwright test`. See [PHASE_7_2_CLOSURE_REPORT.md](PHASE_7_2_CLOSURE_REPORT.md).
