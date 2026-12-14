# MANDATE AI — Phase 3 Closure Report

**Phase:** Phase 3 — Action Gateway, Execution Enforcement & Sandbox Tools  
**Date:** 2026-12-14  
**Release Classification:** **A. VERIFIED** — All required Phase 3 gateway capabilities, sandbox tool registry, DB-backed idempotency & concurrency controls, additive PostgreSQL migration, 20 mandatory test scenarios (service + live PostgreSQL + actual HTTP route handlers), Phase 1 & 2 regression tests, typecheck, lint, and production build passed.

---

## 1. Implementation Summary

- **Action Gateway (`packages/core/src/action-gateway.ts`):**
  - Enforces strict server-side action lifecycle transitions (`RECEIVED -> VALIDATING -> EVALUATING -> DENIED | REQUIRES_APPROVAL | EXECUTING -> EXECUTED | FAILED`).
  - Validates payloads with `.strict()` Zod schemas (`GatewayActionRequestSchema`, `GatewayEvaluateActionRequestSchema`) enforcing 64 KB max size, max depth 10, finite numbers, and recursive prototype-pollution rejection (`__proto__`, `constructor`, `prototype`).
  - Resolves agent and organization identity exclusively from verified bearer credentials; rejects client attempts to inject `decision`, `status`, `policyVersion`, or `organizationId`.
  - Reuses the Phase 2 deterministic policy evaluator and fails closed on missing policy, inactive/unpublished policy, or evaluation exceptions.
  - Enforces DB-backed idempotency via PostgreSQL `@@unique([organizationId, agentId, idempotencyKey])` + canonical `payloadHash`: same key + same payload replays without re-execution; same key + modified payload rejects with `409 IDEMPOTENCY_PAYLOAD_MISMATCH`; concurrent duplicates execute at most once via atomic `EVALUATING -> EXECUTING` state claim.
  - Wraps sandbox execution in bounded timeouts (`runWithTimeout`) with sanitized error classification (`EXECUTION_TIMEOUT`, `SANDBOX_TOOL_ERROR`) and zero stack/internal-detail leakage.
- **Explicit Sandbox Tool Registry (`packages/core/src/sandbox-tools.ts`):**
  - 6 explicitly registered synthetic sandbox tools (`read_customer_record`, `search_documents`, `create_support_ticket`, `update_customer_status`, `simulate_payment`, `finance.get_invoice_status`) with strict Zod input/output schemas and bounded timeouts.
  - Zero dynamic imports, shell commands, arbitrary SQL, host filesystem access, network calls, or real fund transfers.
- **Agent SDK (`packages/agent-sdk/src/client.ts`):**
  - Updated `MandateAgentClient` with typed `evaluate()`, `execute()`, `getActionStatus()`, and `getActionExecution()` routed strictly through `/api/v1/actions/*` with zero bypass capability.

---

## 2. API Endpoint Inventory (Phase 3)

| Method & Path | Auth | Status Codes | Purpose |
| --- | --- | --- | --- |
| `POST /api/v1/actions/evaluate` | Agent Bearer (`mdt_ag_*`) | `200`, `400`, `401`, `403` | Dry-run policy evaluation (never executes tools) |
| `POST /api/v1/actions/execute` | Agent Bearer (`mdt_ag_*`) | `200` (executed), `202` (requires approval), `403` (denied), `404` (unknown tool), `409` (idempotency mismatch), `502` (tool failure/timeout) | Full gateway enforcement & sandbox execution |
| `GET /api/v1/actions` | Human session or Agent Bearer | `200`, `401`, `403` | List tenant-scoped actions (agents scoped to self) |
| `GET /api/v1/actions/:actionId` | Human session or Agent Bearer | `200`, `401`, `404` | Retrieve action with evaluation, risk, and execution summary |
| `GET /api/v1/actions/:actionId/execution` | Human session or Agent Bearer | `200`, `401`, `404` | Retrieve persisted `ExecutionRecord` |

---

## 3. Database Migration & Data Preservation Evidence

- **Migration:** `packages/core/prisma/migrations/20261214012550_phase3_action_gateway/migration.sql` applied additively to live PostgreSQL 19.0 (`mandate_ai`) **without resetting the database**.
- **PostgreSQL Enum Note Handled Cleanly:** Removed same-transaction `SET DEFAULT 'RECEIVED'` on newly added enum values (PostgreSQL `55P04` rule), resolved rollback, and deployed cleanly with `prisma migrate deploy`.
- **Migration Status:** `3 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **Existing Seed Integrity Verified:** `acme-ai-ops` preserved intact (`5` members, `5` tools, `3` agents, `default-guardrails` `ACTIVE`).

---

## 4. Exact Test & Quality Gate Results

| Command | Result | Evidence |
| --- | --- | --- |
| `npm run db:validate` | **PASSED** | `packages/core/prisma/schema.prisma` valid |
| `npm run test` | **PASSED** | **14 test files, 34/34 tests passed** — including live PostgreSQL `action-gateway.integration.test.ts` (all 20 mandatory scenarios + Acceptance A–E + `verifyAuditChain`), live PostgreSQL actual HTTP route handler test `actions-api.integration.test.ts`, and all Phase 1 & 2 regression tests |
| `npm run typecheck` | **PASSED** | All 8 workspace packages passed `tsc --noEmit` |
| `npm run lint` | **PASSED** | `✔ No ESLint warnings or errors` |
| `npm run build` | **PASSED** | Next.js 15.5.29 production build compiled all 28 `/api/v1` endpoints |

---

## 5. Security Findings & Sandbox Limitations

- **Verified Security Invariants:**
  - Fail-closed on missing policy, unpublished/inactive policy, and thrown policy evaluator errors.
  - `DENY` and `REQUIRE_APPROVAL` never invoke sandbox handlers (verified via invocation counters = 0 and null `ExecutionRecord`).
  - Concurrent duplicate requests execute at most once; modified payloads under an existing idempotency key fail with `409 IDEMPOTENCY_PAYLOAD_MISMATCH`.
  - Cross-tenant `getAction` and `getActionExecution` blocked against live PostgreSQL.
  - Hash-chained audit trail (`ACTION_RECEIVED`, `ACTION_DENIED`, `ACTION_REQUIRES_APPROVAL`, `ACTION_EXECUTION_STARTED`, `ACTION_EXECUTED`, `ACTION_EXECUTION_FAILED`, `ACTION_IDEMPOTENCY_CONFLICT`) verified with `verifyAuditChain()`.
- **Honest Sandbox & Scope Limitations:**
  - Sandbox tools execute in-process in Node.js against synthetic in-memory fixtures with bounded `Promise.race` timeouts (not OS/container/Wasm isolation).
  - Human approval resolution & hash-bound re-execution for `REQUIRES_APPROVAL` actions are deferred to **Phase 4** (Approvals & Cryptographic Audit).
  - Per-agent sliding-window rate limiting and daily quota counters are deferred to Phase 4/6/7 hardening.

---

## 6. Documentation Updated

- [docs/ACTION_GATEWAY.md](docs/ACTION_GATEWAY.md)
- [docs/API.md](docs/API.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md)

---

## 7. Git & Release Control

- **Branch:** `main` (local commit only; not pushed, not deployed).
- **Preserved Baselines:** Phase 1 `93587fa`, Phase 2 `93e08eb`.
- **Phase 3 Commit:** Committed cleanly with `feat: implement Phase 3 action gateway and sandbox execution` (hash reported in final response).
