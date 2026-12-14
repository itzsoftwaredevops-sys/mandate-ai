# MANDATE AI — Architecture & Design Decisions

## 1. System Topology: Modular Monolith with Isolated Execution Boundaries

MANDATE AI is structured as a single npm-workspaces monorepo deployed as a modular monolith (`apps/web` serving both the Next.js App Router UI and versioned `/api/v1` route handlers), backed by PostgreSQL via Prisma, with strict package boundaries separating domain logic from HTTP/UI transport:

```text
apps/web (Next.js App Router UI + /api/v1 REST Gateway)
  ├── @mandate/shared-types  (Zod contracts, canonical JSON, error codes)
  ├── @mandate/core          (Prisma schema, DB client, tenant guards, crypto, env)
  ├── @mandate/policy-engine (Constrained JSON DSL, deterministic evaluator)
  ├── @mandate/risk-engine   (Configurable 0–100 weighted risk scorer)
  ├── @mandate/audit-engine  (SHA-256 hash chain + HMAC checkpoints)
  ├── @mandate/agent-sdk     (Typed client SDK: execute() only, no bypass)
  └── @mandate/test-fixtures (Deterministic fixtures + Arena scenario specs)
```

### Why Modular Monolith?
- **Operational simplicity** for solo development and deterministic hackathon demo deployment (single Node.js server + single PostgreSQL database).
- **Strong compile-time and runtime boundaries**: `policy-engine`, `risk-engine`, and `audit-engine` are pure, side-effect-free TypeScript packages that can be unit-tested in milliseconds and later extracted into dedicated services if scale demands it.
- **No direct tool bypass**: Sandbox tool handlers live behind the internal `ActionGateway` service in `@mandate/core` (or server-only web gateway module) and are never exported to the SDK or public routes.

## 2. Core Data Flow (Action Gateway Pipeline)

Every agent action request enters `POST /api/v1/actions/execute` and passes through an indivisible server-side pipeline:

1. **Authenticate & Authorize Identity**: Verify bearer agent credential (prefix lookup + constant-time scrypt/SHA-256 hash comparison), verify credential is not revoked/expired, verify agent is `ACTIVE`, verify organization/tenant status.
2. **Validate & Canonicalize Payload**: Validate request body with Zod; compute deterministic canonical JSON (`canonicalizeJson`) and `SHA-256(canonicalPayload)` as `payloadHash`.
3. **Idempotency & Rate Limit Check**: Enforce per-agent/per-org rate limits and check `(organizationId, agentId, idempotencyKey)` to prevent duplicate execution or replay.
4. **Tool Registry Lookup**: Resolve target tool within the agent's organization; deny immediately if tool does not exist, is disabled, or agent lacks tool scope.
5. **Deterministic Policy Evaluation (`@mandate/policy-engine`)**: Load active published `policy_versions` for the organization. Evaluate rules deterministically in explicit precedence order:
   - **Explicit `DENY` always wins.**
   - Default outcome when no rule matches: **`DENY` (deny-by-default)**.
   - No arbitrary JS `eval`/`Function`; only typed constrained JSON predicates.
6. **Transparent Risk Scoring (`@mandate/risk-engine`)**: Compute a 0–100 score from configurable weighted factors (default: financial impact 25, permission sensitivity 25, data sensitivity 20, reversibility 15, behavioural anomaly 15). Risk is separated from authorization:
   - Explicit policy `DENY` cannot be overridden by low risk.
   - High risk above threshold can escalate an `ALLOW` decision to `REQUIRE_APPROVAL`.
7. **Decision Branching**:
   - `DENY`: Persist `action_request`, `evaluation`, `risk_assessment`, append `audit_event`, return HTTP 403.
   - `REQUIRE_APPROVAL`: Create `approval_request` bound to `(organizationId, agentId, actionRequestId, payloadHash, policyVersionIds, expiresAt)`. Append `audit_event`. Return HTTP 202 with approval metadata.
   - `ALLOW`: Execute the registered **sandbox tool only**, record `execution_record` (distinguishing authorization from execution outcome), append `audit_event`, return HTTP 200.
8. **Approval Resolution & Bound Execution**:
   - Human reviewer (`ADMIN` or `APPROVER` in the same tenant) approves or rejects the `approval_request`.
   - Approval does **not** automatically equate to execution success.
   - Re-execution under an approval verifies: approval is `APPROVED`, not expired, not already consumed (`consumedAt == null`), belongs to the same tenant and agent, and `request.payloadHash === approval.payloadHash`. Any payload modification is rejected and audited.

## 3. Tamper-Evident Audit Architecture (`@mandate/audit-engine`)

- Every security-relevant event appends a row to `audit_events` with a monotonically increasing per-organization `sequenceNumber`.
- Each event stores `previousHash` (genesis `"0".repeat(64)` for sequence 1) and `eventHash = SHA-256(canonicalJson(eventEnvelope + previousHash))`.
- Periodic or on-demand `audit_checkpoints` sign `(organizationId, upToSequence, rootHash, createdAt)` using server-side `AUDIT_CHECKPOINT_HMAC_SECRET` (HMAC-SHA256) so even direct DB tampering of `audit_events` is detected during verification (`POST /api/v1/audit/verify`).

## 4. Gemini AI Boundary

- Gemini API is strictly **advisory** (explanations of decisions, audit summaries, draft policy JSON generation).
- Gemini is **never** in the authorization critical path.
- If Gemini fails, times out, or `GEMINI_API_KEY` is absent, the platform degrades gracefully with deterministic template explanations and never alters allow/deny/approval outcomes.
- All AI-generated draft policies must pass strict Zod policy-DSL validation and require explicit human activation before taking effect.

## 5. Phase 2 Policy Lifecycle & Evaluation Persistence

- Policies follow a strict state machine: `DRAFT` -> `ACTIVE` -> `ARCHIVED`.
- Policy versions follow `DRAFT` -> `PUBLISHED` -> `ARCHIVED`. Once `PUBLISHED`, a version is permanently immutable; modifications require creating a new version (`POST /api/v1/policies/:policyId/versions`) using atomic next-version allocation with unique `(policyId, versionNumber)` enforcement.
- Only `ACTIVE` policies with `PUBLISHED` + `isActive = true` versions are eligible to authorize actions.
- Every evaluation via `POST /api/v1/policies/evaluate` persists an `Evaluation` record (decision, matched rules, trace, context hash, advisory risk metadata) and appends a hash-chained `AuditEvent` via `appendAuditEvent`.
- See [POLICY_ENGINE.md](POLICY_ENGINE.md) for the full DSL schema, operators, precedence rules, and API examples.

## 6. Phase 3 Action Gateway & Sandbox Execution Boundary

- All agent tool executions pass through `ActionGateway` (`packages/core/src/action-gateway.ts`) behind `POST /api/v1/actions/execute`.
- The gateway authenticates the agent token, validates strict payload safety (<= 64 KB, depth <= 10, no prototype pollution), enforces DB-backed idempotency on `(organizationId, agentId, idempotencyKey)` + canonical `payloadHash`, evaluates active published policies deterministically (failing closed on missing policy or evaluation error), and executes only explicitly registered handlers in `SandboxToolRegistry` (`packages/core/src/sandbox-tools.ts`) with bounded timeouts.
- See [ACTION_GATEWAY.md](ACTION_GATEWAY.md) and [API.md](API.md) for full lifecycle, idempotency, and endpoint details.

## 7. Phase 4 Human Approval Workflows & Ed25519 Cryptographic Audit

- `ApprovalService` (`packages/core/src/approval-service.ts`) manages the `PENDING -> APPROVED | REJECTED | CANCELLED | EXPIRED` approval lifecycle with transactional single-winner decision claims and live expiry enforcement.
- `ActionGateway` creates pending approvals on `REQUIRE_APPROVAL`, never executes tools from approval routes, and validates full cryptographic/deterministic binding (`organizationId`, `agentId`, `toolSlug`, `payloadHash`, `policyVersionId`, `expiresAt`, active agent/tool) before atomically consuming `APPROVED -> CONSUMED`.
- `AuditService` (`packages/core/src/audit-service.ts`) and `@mandate/audit-engine` (`ed25519.ts`, `verify-cli.ts`) provide Ed25519-signed checkpoints, multi-key rotation with historical verification, and offline CLI verification.
- See [APPROVAL_WORKFLOWS.md](APPROVAL_WORKFLOWS.md) and [CRYPTOGRAPHIC_AUDIT.md](CRYPTOGRAPHIC_AUDIT.md).

## 8. Phase 5 Gemini Advisory Intelligence, Risk Intelligence & Developer SDK

- `GeminiAdvisorService` (`packages/core/src/gemini-advisor.ts`) integrates `@google/genai` strictly server-side behind sanitization, `<UNTRUSTED_CONTEXT_DATA>` prompt-injection delimiters, strict Zod output validation, caching, rate limits, and graceful `UNAVAILABLE` degradation.
- `@mandate/risk-engine` provides reproducible 0–100 weighted scoring with conservative missing-factor fallbacks (`0.50`) and explicit `INSUFFICIENT_DATA` behavioral anomaly reporting.
- `@mandate/agent-sdk` (`MandateClient`) compiles to ESM + `.d.ts` declarations (`dist/`) with typed errors, runtime response validation, credential redaction, and safe idempotent retry/recovery.
- See [GEMINI_INTEGRATION.md](GEMINI_INTEGRATION.md), [RISK_ENGINE.md](RISK_ENGINE.md), and [SDK_INTEGRATION.md](SDK_INTEGRATION.md).

## 9. Phase 6 Security Operations Dashboard & MANDATE Arena

- `DashboardService` (`packages/core/src/dashboard-service.ts`) computes live tenant-scoped aggregates directly from PostgreSQL (`Promise.all`, indexed queries, zero hardcoded metrics).
- `ArenaService` (`packages/core/src/arena-service.ts`) orchestrates 10 real adversarial scenarios against `ActionGateway`, `PolicyService`, `ApprovalService`, `IdentityService`, and `AuditService` with instrumented sandbox tool invocation counters and persisted `ArenaRun` records (`arena_runs`).
- See [MANDATE_ARENA.md](MANDATE_ARENA.md), [DASHBOARD.md](DASHBOARD.md), and [DEMO_RUNBOOK.md](DEMO_RUNBOOK.md).

## 10. Dependency Selection Rationale

| Concern | Choice | Rationale |
| --- | --- | --- |
| Framework | Next.js 15 (App Router) + React 19 | Single deployable full-stack app, Server Components, Route Handlers for `/api/v1`. |
| Styling / UI | Tailwind CSS 3 + shadcn/ui primitives + Lucide | Crisp obsidian/graphite + mint design system, accessible Radix/shadcn primitives, zero bloat. |
| Database / ORM | PostgreSQL 16 + Prisma 6 | Relational integrity, composite tenant indexes, migrations, type-safe queries. |
| Validation | Zod 3 | Shared runtime + compile-time schemas across API, SDK, policy DSL, and env config. |
| Testing | Vitest 3 + Playwright | Fast pure-TS unit/integration tests + real browser E2E for dashboard and Arena. |
| Typography | Inter / Space Grotesk + IBM Plex Mono | Editorial clarity with monospaced technical values, hashes, and policy payloads. |


## Phase 7.2 Architecture Updates (`v1.0.0-rc.2`)
- **Bounded HTTP Ingress (`apps/web/src/lib/api-helpers.ts`):** `readBoundedUtf8Body()` enforces a `256 KiB` byte ceiling with early `ReadableStream` cancellation prior to `JSON.parse()` and Zod 4 validation.
- **Database-Backed Session Store (`user_sessions`):** Stores SHA-256 hashes of `v2` CSPRNG `jti` session tokens for instant per-session server-side revocation on logout (`docs/security/phase-7.2/SESSION_SECURITY.md`).
- **Non-Blocking KDF & Provider-Neutral Boundaries:** `IdentityService` uses async `crypto.scrypt`; `RateLimitStore` (`packages/core/src/rate-limit.ts`) and `AuditKeyProvider` (`packages/core/src/audit-service.ts`) define provider-neutral interfaces for future Redis/PostgreSQL rate limiting and KMS/HSM signing.
