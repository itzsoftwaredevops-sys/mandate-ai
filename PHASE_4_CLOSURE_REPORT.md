# MANDATE AI — Phase 4 Closure Report

**Phase:** Phase 4 — Human Approval Workflows, Cryptographic Audit Evidence & Verification  
**Date:** 2026-12-14  
**Release Classification:** **A. VERIFIED** — All required Phase 4 approval workflows, gateway cryptographic/deterministic binding, Ed25519 signed checkpoints, key rotation, independent CLI verification, UI pages, additive PostgreSQL migration, live PostgreSQL & HTTP route integration tests, Phase 1–3 regression tests, typecheck, lint, and production build passed.

---

## 1. Executive Summary

Phase 4 completes MANDATE AI's human-in-the-loop authorization and independently verifiable audit evidence layers. Sensitive agent actions evaluated as `REQUIRE_APPROVAL` create a bound `PENDING` approval request without executing the tool; authorized human operators (`OWNER`, `ADMIN`, `APPROVER`) record immutable approval/rejection decisions via `/api/v1/approvals/*` and the Approval Center UI; and only the `ActionGateway` executes approved actions once after re-verifying tenant, agent, tool, canonical payload hash, expiry, active agent/tool, and active policy version. Audit chains are anchored by Ed25519-signed checkpoints supporting multi-key rotation and offline CLI verification without database or private key access.

---

## 2. Implemented Features

- **Human Approval Lifecycle (`packages/core/src/approval-service.ts`):** `PENDING -> APPROVED | REJECTED | CANCELLED | EXPIRED -> CONSUMED`, atomic single-winner transitions, live expiry enforcement without cron dependency, default self-approval prohibition, and immutable `decisionEvidenceHash`.
- **Gateway Approval Binding (`packages/core/src/action-gateway.ts`):** `REQUIRE_APPROVAL` creates a bound `ApprovalRequest` (`202`, `executed: false`); re-submission with `approvalId` verifies tenant, agent, tool, canonical `payloadHash`, expiry, active agent/tool, and active `policyVersionId`, then atomically consumes `APPROVED -> CONSUMED` before executing the registered sandbox tool once.
- **Ed25519 Cryptographic Audit (`packages/audit-engine/src/ed25519.ts`, `verify-cli.ts`, `packages/core/src/audit-service.ts`):** Node.js built-in Ed25519 checkpoint signing, public-key registry (`audit_signing_keys`) with rotation preserving historical verification, evidence bundle export (zero private keys), and standalone offline CLI verifier (`npm run audit:verify-file`).
- **REST API (`/api/v1`):** 11 new endpoints across `/api/v1/approvals/*` and `/api/v1/audit/*`.
- **Control Plane UI (`apps/web`):** Obsidian/graphite + mint [Approval Center](apps/web/src/app/approvals/page.tsx), [Approval Detail](apps/web/src/app/approvals/%5BapprovalId%5D/page.tsx) (deliberate confirmation & separate Approval vs Execution states), [Audit Evidence](apps/web/src/app/audit/page.tsx), and [Login](apps/web/src/app/login/page.tsx).

---

## 3. Database Migration Evidence

- **Migration:** `packages/core/prisma/migrations/20261214013800_phase4_approvals_and_crypto_audit/migration.sql` (2,008 bytes, additive, zero DB reset).
- **Applied:** `npx prisma migrate deploy` -> `4 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **Schema Consistency:** `npm run db:validate` passed; Prisma Client v6.19.3 regenerated cleanly; Phase 1–3 records preserved intact.

---

## 4. Approval Lifecycle & Enforcement Semantics

- **Separation of Approval & Execution:** Approval routes never execute tools; `ActionGateway` remains the sole execution authority.
- **Policy Drift Protection:** If the bound `policyVersionId` is archived or deactivated between request/approval and execution, both `ApprovalService.approveRequest` and `ActionGateway.executeWithApproval` fail closed (`409 POLICY_CHANGED_SINCE_REQUEST` / `POLICY_CHANGED_SINCE_APPROVAL`).
- **Acceptance Scenarios Verified End-to-End:**
  - **Scenario A (Approval required):** `REQUIRE_APPROVAL` creates `PENDING` approval; sandbox handler invocation count = `0`.
  - **Scenario B (Authorized approval):** Authorized human approves; exact payload executes once through `ActionGateway` (`status: EXECUTED`, `approval: CONSUMED`).
  - **Scenario C (Payload substitution):** Mutated payload rejected (`409 APPROVAL_PAYLOAD_MISMATCH`); handler count unchanged.
  - **Scenario D (Rejection):** Rejected approval permanently blocks subsequent execution (`403 APPROVAL_NOT_APPROVED`).
  - **Scenario E (Expiry):** Live `expiresAt <= now` blocks both approval and execution even without any background expiry job.
  - **Scenario F (Audit integrity):** Ed25519 checkpoints across key rotation (`v1` -> `v2`) verify cleanly; modified exported evidence fails offline CLI verification (exit code `1`).
  - **Scenario G (Tenant isolation):** Org B cannot inspect, approve, reject, or verify Org A's approvals or checkpoints (`404`).

---

## 5. RBAC & Tenant Isolation Results

- Enforced server-side via Phase 1 `assertPermission` (`approval:read`, `approval:decide`, `audit:read`, `audit:verify`, `org:update`).
- `VIEWER` rejected (`403`) from approving/rejecting; agent tokens rejected (`401`) from human approval endpoints; cross-tenant lookups/mutations blocked (`404`) against live PostgreSQL.

---

## 6. Concurrency & Replay Protection Evidence

- Concurrent `Promise.allSettled` approvals on the same `PENDING` request produce exactly 1 fulfilled decision and 1 `409 CONCURRENT_APPROVAL_DECISION` rejection.
- Replaying a `CONSUMED` approval is rejected (`409 APPROVAL_ALREADY_CONSUMED`) and audited (`APPROVAL_REPLAY_ATTEMPT`) without re-executing the sandbox handler.

---

## 7. Cryptographic Design, Key Handling & Limitations

- **Algorithm:** Ed25519 (`node:crypto`) over canonical JSON checkpoint payloads (`organizationId`, `fromSequence`, `upToSequence`, `headHash`, `createdAtIso`, `signingKeyId`, `signatureAlgorithm`).
- **Key Storage:** Private keys are never stored in PostgreSQL, never returned by APIs, and excluded from Git (`.mandate-keys/`, `*.pem`, `*.key`). Only public keys are stored in `audit_signing_keys`.
- **Production Limitation:** `LocalDevEd25519KeyProvider` is suitable for local development/hackathon demos only; production deployments require a KMS/HSM signer and external WORM checkpoint anchoring. Hash chains and signatures detect tampering rather than preventing privileged DB mutation.

---

## 8. Independent Verification Results

- Verified exported evidence bundles via `packages/audit-engine/src/verify-cli.ts` in an isolated subprocess with zero DB or private key access: valid bundle exited `0` (`valid: true`); tampered bundle exited `1` (`INVALID_EVENT_HASH`).

---

## 9. Exact Commands & Quality Gate Results

| Command | Result | Details |
| --- | --- | --- |
| `npm run db:validate` | **PASSED** | `packages/core/prisma/schema.prisma` valid |
| `npx prisma migrate status --schema=packages/core/prisma/schema.prisma` | **PASSED** | `4 migrations found`, `Database schema is up to date!` |
| `npm run test` | **PASSED** | **17 test files, 37/37 tests passed** (Phase 1–3 regressions + `ed25519.test.ts` + CLI + live PostgreSQL `approvals-and-audit.integration.test.ts` + actual HTTP routes `approvals-audit-api.integration.test.ts`) |
| `npm run typecheck` | **PASSED** | All 8 workspaces passed `tsc --noEmit` |
| `npm run lint` | **PASSED** | `✔ No ESLint warnings or errors` |
| `npm run build` | **PASSED** | Next.js 15.5.29 production build compiled all 39 `/api/v1` routes + 4 UI pages (`/approvals`, `/approvals/[approvalId]`, `/audit`, `/login`) |

---

## 10. Documentation Deliverables

- [docs/APPROVAL_WORKFLOWS.md](docs/APPROVAL_WORKFLOWS.md)
- [docs/CRYPTOGRAPHIC_AUDIT.md](docs/CRYPTOGRAPHIC_AUDIT.md)
- Updated [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md), and [docs/API.md](docs/API.md).

---

## 11. Known Limitations & Residual Risks

- Local Ed25519 key storage in `.mandate-keys/` is dev-only; production requires KMS/HSM.
- Browser Playwright E2E tests for the Approval Center & Audit UI are scheduled for Phase 6/7 alongside MANDATE Arena.
- Rate limiting on `/api/v1/auth/*` and `/api/v1/actions/*` is scheduled for Phase 6/7 hardening.

---

## 12. Git & Release Control

- **Branch:** `main` (local commit only; not pushed, not deployed).
- **Preserved Baseline:** `7c363d0`.
- **Phase 4 Commit:** `feat: implement Phase 4 human approvals and cryptographic audit` (hash reported in final response; `.env`, `.mandate-keys/`, and `*.pem` verified gitignored and untracked).
