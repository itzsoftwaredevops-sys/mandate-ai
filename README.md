# MANDATE AI (`v1.0.0-rc.2`)

**MANDATE AI — The Trust & Control Plane for Autonomous AI Agents.**  
**Every AI action must earn permission.**

MANDATE AI places a deterministic authorization and enforcement layer between autonomous AI agents and the tools they use. It authenticates agents, evaluates proposed actions against organizational policies, blocks unauthorized requests, routes sensitive operations through human approval, executes approved actions through a controlled gateway, and records tamper-evident audit evidence.

> **Why It Matters:** Prompt instructions are probabilistic and passive monitoring only reports damage after execution. MANDATE AI's core innovation is **fail-closed execution enforcement** — separating intelligence from authority so an AI model can never approve or override its own attack.

---

## 1. The Problem & Key Differentiators

Autonomous AI agents increasingly call state-changing tools — reading customer records, updating accounts, and initiating payments. Static API keys and system prompts fail under indirect prompt injection, parameter tampering, and replay attacks.

**What Makes MANDATE AI Different:**
- **Deterministic Enforcement (Not Monitoring Alone):** A pure `< 1 ms` JSON DSL policy engine (`EXPLICIT_DENY > REQUIRE_APPROVAL > EXPLICIT_ALLOW > DEFAULT_DENY`) with zero `eval()`/`Function()` is the sole authorization authority.
- **Strict AI Authority Boundary:** Google Gemini (`@google/genai`) is strictly an optional **advisory** layer for human-readable explanations — it never grants, denies, or overrides permissions, and degrades cleanly to `UNAVAILABLE` if offline or unconfigured.
- **Payload-Hash & Policy-Drift-Bound Human Approvals:** Sensitive actions pause in `PENDING` (`0` executions) until an authorized human approves. Approvals cryptographically bind tenant, agent, tool, canonical SHA-256 `payloadHash`, expiry, and the **full active policy set** (even activating a new emergency `DENY` policy invalidates stale approvals).
- **Live Adversarial Proof (MANDATE Arena):** Ten real attack scenarios execute against the actual Action Gateway and PostgreSQL database, proving `0` unauthorized tool handler invocations.
- **Offline-Verifiable Cryptographic Audit:** Append-only per-tenant SHA-256 hash chains anchored by Ed25519 signed checkpoints, verifiable offline via CLI with zero database or private-key access.

---

[Project overview · MANDATE AI and agent authorization](https://abdulganiyyu-dev.web.app/projects/mandate-ai)

## 2. Architecture Overview

```text
AI Agent (@mandate/agent-sdk)
  -> Bounded HTTP Ingress (256 KiB UTF-8 stream cap + Zod 4.6.7)
  -> Agent Auth (async scrypt + revocable mdt_ag_* credentials)
  -> ActionGateway (tenant scope + allowedToolSlugs + dbTool.isEnabled + rate limit)
  -> Deterministic Policy Engine (< 1 ms) + Deterministic Risk Engine (0-100)
  -> [DENY: fail closed] | [REQUIRE_APPROVAL: hash-bound human approval] | [ALLOW: atomic idempotent sandbox execution]
  -> SHA-256 Hash-Chained Audit + Ed25519 Signed Checkpoints (offline CLI verifiable)
  -> Optional Advisory Gemini Explanation (non-authoritative)
```

**Modular Monolith (`npm workspaces`):**
- `apps/web` — Next.js 15 App Router UI (`/`, `/login`, `/dashboard`, `/agents`, `/policies`, `/actions`, `/approvals`, `/approvals/[approvalId]`, `/arena`, `/audit`) + 50 versioned `/api/v1/*` endpoints
- `packages/core` — PostgreSQL + Prisma schema (**6 additive migrations**), `IdentityService`, `PolicyService`, `ActionGateway`, `SandboxToolRegistry`, `ApprovalService`, `AuditService`, `GeminiAdvisorService`, `DashboardService`, `ArenaService`, `RateLimitStore`
- `packages/policy-engine` — Pure deterministic policy DSL validator & evaluator
- `packages/risk-engine` — Pure 0–100 weighted risk calculator with conservative missing-factor fallbacks
- `packages/audit-engine` — SHA-256 hash chain, Ed25519 checkpoint signing/verification, and offline CLI verifier
- `packages/agent-sdk` — Buildable TypeScript SDK (`@mandate/agent-sdk@1.0.0-rc.2`, `MandateClient`) with typed outcomes, credential redaction, and safe idempotent recovery
- `packages/shared-types` — Strict Zod `4.6.7` schemas and deterministic canonical JSON / SHA-256 helpers
- `packages/test-fixtures` — Shared deterministic demo policy and scenario fixtures

---

## 3. Implemented Capabilities (`v1.0.0-rc.2`)

- **Agent Identity & Tenancy:** Multi-tenant organizations, server-side RBAC (`OWNER`, `ADMIN`, `APPROVER`, `ANALYST`, `VIEWER`), DB-backed revocable `v2` human sessions (`user_sessions` storing SHA-256 `tokenHash`, `Cache-Control: no-store`), and revocable/rotatable `mdt_ag_*` agent credentials hashed with async `node:crypto` `scrypt`.
- **Policy & Risk Intelligence:** Versioned, immutable published JSON policies with atomic activation; transparent 0–100 risk scoring (separated from authorization); optional Gemini advisory explanations with secret redaction and delimiter-breakout stripping.
- **Action Gateway & Approvals:** Bounded `256 KiB` stream-reading HTTP JSON parser (`413`/`415`/`400`, `0` route bypasses), per-agent tool allowlists and rate limits, atomic PostgreSQL idempotency and single-use `APPROVED -> CONSUMED` approval consumption, and 6 synthetic in-process sandbox tools.
- **Cryptographic Audit & Arena:** SHA-256 hash chain, Ed25519 signed checkpoints with key rotation, offline verification CLI (`npm run audit:verify-file`), and 10 live adversarial scenarios in MANDATE Arena.

---

## 4. Security Model & Hardening Highlights (`v1.0.0-rc.2`)

- **Revocable Human Sessions (`F-11`):** Persisted SHA-256 session-token hashes in `user_sessions`; `POST /api/v1/auth/logout` revokes sessions server-side (`401 SESSION_REVOKED` on replay); legacy `v1` stateless tokens are invalidated.
- **Bounded Request Ingress (`F-14`):** Shared `readBoundedUtf8Body()` enforces a `256 KiB` UTF-8 byte ceiling with early stream cancellation across all JSON routes (`0` direct `request.json()` bypasses).
- **Async KDF (`F-12`):** Password and agent credential hashing/verification use non-blocking `crypto.scrypt` with constant-time comparison.
- **Upgraded Validation (`DEP-01`):** `zod@4.6.7` deduped across all 6 workspaces (`0` runtime-reachable production advisories in `npm audit --omit=dev`).
- **Gateway & Auth Protections (`F-04`/`F-05`/`F-07`):** Singleton service lifecycles, HTTP security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `CSP frame-ancestors 'none'`), and per-IP authentication rate limiting (`429 AUTH_RATE_LIMITED` + `Retry-After`).

---

## 5. Local Installation & Environment Setup

### Prerequisites
- Node.js `>= 20` (verified on `v24.19.0`), npm `>= 10` (verified on `11.17.0`), PostgreSQL `16+` (verified on PostgreSQL `19.0` locally), and Chrome/Chromium (optional, for Playwright E2E).

### Environment Configuration
1. Copy the example environment file (never commit `.env` or real secrets):
   ```bash
   cp .env.example .env
   ```
2. Configure your local `.env` using the placeholders in `.env.example`:
   - `DATABASE_URL` — Local PostgreSQL connection URL (use a dedicated local database, e.g., `mandate_ai_demo`).
   - `AUTH_SESSION_SECRET` — Random server-side secret (`>= 32` characters).
   - `AUDIT_CHECKPOINT_HMAC_SECRET` — Random server-side secret for legacy HMAC metadata.
   - `GEMINI_API_KEY` — **Optional.** Core authorization, approvals, Arena, and audit run 100% locally without it.
   - Ed25519 keys are auto-generated in gitignored `.mandate-keys/` for local development unless supplied via `AUDIT_ED25519_PRIVATE_KEY_PEM` / `AUDIT_ED25519_PUBLIC_KEY_PEM`.

### Install, Migrate & Seed
```bash
npm install
npm run db:generate
npx prisma migrate deploy --schema=packages/core/prisma/schema.prisma
npm run db:seed
```

### Run Locally (Development or Production Build)
```bash
# Development server
npm run dev

# Or production build + local production server
npm run build
npm run start --workspace=@mandate/web -- -p 3000 -H 127.0.0.1
```
Open `http://127.0.0.1:3000/login` (seeded local workspace `acme-ai-ops` accounts and walkthrough are documented in [docs/DEMO_RUNBOOK.md](docs/DEMO_RUNBOOK.md)).

---

## 6. Testing, Verification & Reproducible Demo

```bash
npm run db:validate        # Validate Prisma schema
npm run test               # 24 test files / 65 Vitest tests (incl. 8 live PostgreSQL suites + offline CLI)
npm run typecheck          # Strict tsc --noEmit across all 8 workspaces
npm run lint               # ESLint checks on @mandate/web
npm run build              # Next.js 15 production build + @mandate/agent-sdk build
npx playwright test        # 3 live Chrome E2E tests against production server
npx tsx scripts/benchmark-rc2.ts   # Reproducible benchmarks on a disposable PostgreSQL DB
npm run audit:verify-file -- ./mandate-audit-evidence.json   # Offline Ed25519 audit verification
```

**Locally Verified Evidence (`v1.0.0-rc.2`, commit `f5a2b05`):**
- `65/65` Vitest tests passing (24 files), `3/3` Playwright Chrome E2E tests passing, `8/8` workspace typechecks passing, clean lint, clean production build, `10/10` live MANDATE Arena scenarios passing, and `0` errors across 9 disposable-DB benchmark metrics (`0.15 ms` p50 6-rule policy eval).

---

## 7. Developer SDK Integration

Integrate autonomous agents with `@mandate/agent-sdk` (see [docs/SDK_INTEGRATION.md](docs/SDK_INTEGRATION.md)):

```ts
import { MandateClient } from "@mandate/agent-sdk";

const mandate = new MandateClient({
  baseUrl: process.env.MANDATE_BASE_URL!,
  agentCredential: process.env.MANDATE_AGENT_CREDENTIAL!,
});

const result = await mandate.execute({
  tool: "create_support_ticket",
  input: { subject: "Account review", priority: "MEDIUM" },
  idempotencyKey: "ticket-2026-001",
});
// Typed outcomes: "EXECUTED" | "REQUIRES_APPROVAL" | "DENIED" | "FAILED"
```

---

## 8. Known Limitations & Deferred Production Infrastructure

MANDATE AI `v1.0.0-rc.2` is a **locally verified release candidate** — not third-party security certified or multi-node production load tested:
- **Key Management & Immutability (`F-13a`, Deferred):** Local `.mandate-keys/` Ed25519 storage provides tamper evidence for local RC/demo use; production requires KMS/HSM-backed signing (`AuditKeyProvider`) and external WORM checkpoint anchoring.
- **Distributed Rate Limiting (`F-13b`, Deferred):** Current rate limiters use bounded single-node in-memory counters (`InMemoryRateLimitStore`); multi-instance production requires a Redis or PostgreSQL `RateLimitStore`.
- **Synthetic Sandbox Tools:** Built-in tools operate on isolated synthetic fixtures (no real financial transfers, live customer PII, or destructive production operations). Real connectors require isolated worker/container boundaries.
- **Non-Runtime Dependency Advisories:** `npm audit --omit=dev` reports `0` critical and `0` runtime-reachable advisories; `5` high / `1` moderate build-time (`postcss` nested under Next 15) and CLI-only (`prisma`/`@prisma/config`) advisories are tracked for post-RC major upgrades.

**Roadmap:** KMS/HSM `AuditKeyProvider` + WORM anchoring -> Redis/PostgreSQL `RateLimitStore` -> isolated real tool / MCP connectors -> Next.js 16 upgrade -> external security assessment.

---

## 9. Open-Source & AI-Assisted Development Credits

- **Frameworks & Libraries:** Next.js, React, TypeScript, Tailwind CSS, Prisma ORM, PostgreSQL, Zod, Vitest, Playwright, and Node.js `crypto` (Ed25519, SHA-256, `scrypt`).
- **Optional Runtime AI Integration:** Google Gemini API via `@google/genai` (strictly optional advisory explanations; never used for authorization).
- **AI-Assisted Development Disclosure:** MANDATE AI was developed with the assistance of AI-powered software development tools (including Google Antigravity). The developer directed the architecture, implementation, testing, security review, and release process. Third-party AI services and open-source libraries are credited where applicable; no third-party provider endorses MANDATE AI.

---

## 10. License

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.
