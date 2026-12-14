# MANDATE AI — Phase 2 Closure Report

**Phase:** Phase 2 — Deterministic Policy Engine & Policy Management API  
**Date:** 2026-12-14  
**Release Classification:** **A. VERIFIED** — All required Phase 2 capabilities, Prisma additive migration, idempotent seed upgrade, 20 mandatory policy/security test cases, live PostgreSQL integration tests, Phase 1 regression tests, typecheck, lint, and production build passed.

---

## 1. Architecture Changes

- **Additive Policy Lifecycle Schema (`packages/core/prisma/schema.prisma`):**
  - Added `PolicyStatus` (`DRAFT`, `ACTIVE`, `ARCHIVED`) and `PolicyVersionStatus` (`DRAFT`, `PUBLISHED`, `ARCHIVED`) enums.
  - Extended `Policy` with `status`, `currentActiveVersionId`, and `createdById`.
  - Extended `PolicyVersion` with `status`, `createdById`, and composite tenant/status index while preserving `@@unique([policyId, versionNumber])`.
  - Extended `Evaluation` (nullable `actionRequestId`) with `agentId`, `toolSlug`, `actionName`, `policyId`, `policyVersionId`, `policyVersionNumber`, `contextHash`, `traceJson`, `riskScore`, and `riskLevel` so standalone policy evaluations (Phase 2) and Action Gateway evaluations (Phase 3) share one unified evidence model.
- **Constrained Deterministic Policy Engine (`@mandate/policy-engine`):**
  - Strict `.strict()` Zod discriminated-union condition schema supporting exactly 10 typed operators (`equals`, `not_equals`, `in`, `not_in`, `greater_than`, `greater_than_or_equal`, `less_than`, `less_than_or_equal`, `contains`, `exists`).
  - Document safety validator (`validatePolicyDocument`) enforcing 128 KB max size, max nesting depth 10, max 200 rules, unique rule IDs, and recursive prototype-pollution key rejection (`__proto__`, `constructor`, `prototype`).
  - Pure deterministic `evaluatePolicies()` enforcing strict precedence (`EXPLICIT_DENY` > `REQUIRE_APPROVAL` > `EXPLICIT_ALLOW` > `DEFAULT_DENY`), ignoring disabled rules and unpublished/inactive versions, with full trace and canonical `contextHash`.
- **Policy Management Service & Hash-Chained Audit Writer (`@mandate/core`):**
  - Implemented `PolicyService` (`createPolicy`, `getPolicy`, `listPolicies`, `listPolicyVersions`, `createPolicyVersion`, `validatePolicy`, `publishPolicy`, `activatePolicy`, `archivePolicy`, `evaluatePolicy`, `getEvaluation`).
  - Implemented `appendAuditEvent()` using `@mandate/audit-engine` to append per-tenant hash-chained `AuditEvent` records on policy mutations and every evaluation, with concurrency retry on sequence contention.
  - Integrated advisory risk calculation (`@mandate/risk-engine`) into evaluation metadata without allowing risk scores or AI models to override deterministic policy authorization.

---

## 2. API Endpoint Inventory (`/api/v1`)

| Method & Path | Auth & RBAC | Purpose |
| --- | --- | --- |
| `POST /api/v1/policies` | Human session (`policy:write`) | Create `DRAFT` policy + v1 |
| `GET /api/v1/policies` | Human session (`policy:read`) | List tenant policies |
| `GET /api/v1/policies/:policyId` | Human session (`policy:read`) | Get policy and version history |
| `GET /api/v1/policies/:policyId/versions` | Human session (`policy:read`) | List policy versions |
| `POST /api/v1/policies/:policyId/versions` | Human session (`policy:write`) | Create new draft version (concurrency-safe) |
| `POST /api/v1/policies/:policyId/validate` | Human session (`policy:read`) | Validate policy document |
| `POST /api/v1/policies/:policyId/publish` | Human session (`policy:publish`) | Publish `DRAFT` version (immutable) |
| `POST /api/v1/policies/:policyId/activate` | Human session (`policy:publish`) | Atomically activate `PUBLISHED` version |
| `POST /api/v1/policies/:policyId/archive` | Human session (`policy:publish`) | Archive policy & deactivate versions |
| `POST /api/v1/policies/evaluate` | Human (`policy:read`) or active Agent token | Evaluate action, persist `Evaluation` + `AuditEvent` |
| `GET /api/v1/evaluations/:evaluationId` | Human session (`policy:read`) | Fetch tenant-scoped evaluation evidence |

---

## 3. Database Migration & Seed Verification

- **Migration:** `packages/core/prisma/migrations/20261214011548_phase2_policy_engine/migration.sql` applied cleanly against live PostgreSQL 19.0 (`mandate_ai`) **without resetting the database**.
- **Migration Status:** `2 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **Seed Idempotency & Data Preservation:** Re-ran `npm run db:seed` (`Seed complete for organization 'acme-ai-ops'.`) and queried PostgreSQL directly:
  - Phase 1 seed intact: `5` members, `5` sandbox tools, `3` agents.
  - `default-guardrails` upgraded in place: `status: "ACTIVE"`, `currentActiveVersionId: "cmxmk5mth000tuq9sc2bs9sgk"`, version `1` (`status: "PUBLISHED"`, `isActive: true`, `documentHash: bc1a3e031e1a0098290844c79a705a9e9d6e82988953625cfeeba5a2b3d53213`).

---

## 4. Test & Quality Gate Results

| Command | Result | Exact Evidence |
| --- | --- | --- |
| `npm run db:validate` | **PASSED** | `packages/core/prisma/schema.prisma` valid |
| `npm run test` | **PASSED** | **12 test files, 32/32 tests passed** (`evaluator.test.ts` 10 tests covering mandatory cases 1–15; `policy-service.integration.test.ts` live PostgreSQL test covering cases 16–20 + audit chain verification; `policies-api.test.ts` 2 tests; plus all Phase 1 unit & live PostgreSQL regression tests) |
| `npm run typecheck` | **PASSED** | All 8 workspaces passed `tsc --noEmit` |
| `npm run lint` | **PASSED** | `✔ No ESLint warnings or errors` |
| `npm run build` | **PASSED** | Next.js 15.5.29 production build compiled all 23 `/api/v1` endpoints |

---

## 5. Security Review Summary

- **No Dynamic Code Execution:** Zero `eval()`, `Function()`, or arbitrary JS expressions; strict Zod discriminated unions reject unknown operators, invalid operand types, unexpected properties, excessive nesting, oversized payloads, and prototype-pollution keys.
- **Unbypassable Precedence:** Explicit `DENY` always beats `REQUIRE_APPROVAL` and `ALLOW` regardless of priority; unpublished/inactive versions and disabled rules cannot authorize actions.
- **Immutability & Concurrency:** Published versions cannot be re-published or edited (`updateMany` where `status: "DRAFT"` inside `$transaction`); concurrent version creation retries cleanly on unique `(policyId, versionNumber)` collisions.
- **Tenant Isolation & RBAC:** Every policy and evaluation query filters by verified `organizationId`; cross-tenant agent/policy/evaluation access and unauthorized `VIEWER` activation are blocked and verified against live PostgreSQL.
- **Audit Privacy:** `AuditEvent` payloads record `contextHash` and structured decision metadata—never raw agent tokens, session cookies, or raw sensitive payloads.

---

## 6. Documentation Updated

- [docs/POLICY_ENGINE.md](docs/POLICY_ENGINE.md) — Policy DSL schema, operators, precedence rules, API inventory, example policy, sample evaluation request/response.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Phase 2 policy lifecycle and evaluation persistence architecture.
- [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) — Policy injection/prototype pollution and draft/version race threat mitigations.

---

## 7. Known Limitations

- **Action Execution & Approval Binding:** `POST /api/v1/policies/evaluate` performs deterministic policy evaluation and evidence persistence only; actual sandbox tool execution, idempotency, rate limiting, and hash-bound human approvals are scheduled for Phases 3 and 4.
- **HTTP-Level Authenticated Route Integration Tests:** Route-level auth rejection (`401`) is tested in `policies-api.test.ts`, while full authenticated business-logic integration is verified at the `PolicyService` + live PostgreSQL layer; full browser/HTTP E2E tests are scheduled for Phases 6–7.

---

## 8. Git & Release Control

- **Branch:** `main` (not pushed, not deployed).
- **Phase 1 Baseline:** `93587fa` preserved intact.
- **Phase 2 Commit:** Committed locally after all gates passed (see commit hash in final response).
