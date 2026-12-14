# MANDATE AI — Versioned REST API (`/api/v1`)

## Health
- `GET /api/v1/health` — Service health probe.

## Phase 1 — Identity, Tenancy, RBAC & Agent Credentials
- `POST /api/v1/auth/register` — Register user + default organization (`OWNER`) atomically.
- `POST /api/v1/auth/login` — Authenticate and set `HttpOnly` session cookie.
- `POST /api/v1/auth/logout` — Clear session cookie.
- `GET /api/v1/auth/me` — Return active verified session context.
- `GET /api/v1/organizations`, `POST /api/v1/organizations` — List or create workspaces.
- `GET /api/v1/organizations/:orgId/members`, `POST /api/v1/organizations/:orgId/members`, `PATCH /api/v1/organizations/:orgId/members/:memberId` — Tenant-scoped membership & anti-escalation role management.
- `GET /api/v1/agents`, `POST /api/v1/agents`, `GET /api/v1/agents/:agentId`, `PATCH /api/v1/agents/:agentId` — Agent registry & lifecycle (`ACTIVE`, `SUSPENDED`, `REVOKED`).
- `GET /api/v1/agents/:agentId/credentials`, `POST /api/v1/agents/:agentId/credentials`, `POST .../revoke`, `POST .../rotate` — Salted `scrypt` credential issuance, revocation, and atomic rotation.
- `GET /api/v1/agents/whoami` — Verify bearer agent credential.

## Phase 2 — Deterministic Policy Management
- `POST /api/v1/policies`, `GET /api/v1/policies`, `GET /api/v1/policies/:policyId`
- `GET /api/v1/policies/:policyId/versions`, `POST /api/v1/policies/:policyId/versions`
- `POST /api/v1/policies/:policyId/validate`
- `POST /api/v1/policies/:policyId/publish`
- `POST /api/v1/policies/:policyId/activate`
- `POST /api/v1/policies/:policyId/archive`
- `POST /api/v1/policies/evaluate`
- `GET /api/v1/evaluations/:evaluationId`

## Phase 3 — Action Gateway & Execution Enforcement
- `POST /api/v1/actions/evaluate` — Dry-run policy evaluation for an authenticated agent (`200`). Never executes tools.
- `POST /api/v1/actions/execute` — Full gateway enforcement + sandbox execution (`200` executed, `202` requires approval + `approvalId`, `403` denied, `404` unknown tool, `409` idempotency/approval payload mismatch or expiry, `502` sandbox failure/timeout). Accepts optional `approvalId` to execute an approved action once.
- `GET /api/v1/actions` — List tenant-scoped actions (human or agent scoped to self).
- `GET /api/v1/actions/:actionId` — Get action request with evaluation, risk, and execution summary.
- `GET /api/v1/actions/:actionId/execution` — Get persisted `ExecutionRecord` for an action.

## Phase 4 — Human Approvals & Cryptographic Audit
- `GET /api/v1/approvals` — Paginated, filterable tenant approval queue (`status`, `agentId`, `toolSlug`, `requestedById`, `createdAfter`, `createdBefore`, `expiresBefore`, `limit`, `offset`).
- `GET /api/v1/approvals/:approvalId` — Approval detail with binding hash, risk, policy version, and separate execution status.
- `POST /api/v1/approvals/:approvalId/approve` — Atomically approve a pending request (`OWNER`/`ADMIN`/`APPROVER`); never executes tools directly.
- `POST /api/v1/approvals/:approvalId/reject` — Atomically reject a pending request (permanently blocks execution).
- `POST /api/v1/approvals/:approvalId/cancel` — Atomically cancel a pending request.
- `GET /api/v1/audit/events` — List tenant append-only audit events.
- `GET /api/v1/audit/checkpoints`, `POST /api/v1/audit/checkpoints`, `GET /api/v1/audit/checkpoints/:checkpointId` — List, sign (Ed25519), and inspect checkpoints.
- `POST /api/v1/audit/verify` — Verify tenant hash chain and Ed25519 checkpoint signatures.
- `GET /api/v1/audit/export` — Export offline-verifiable JSON evidence bundle (zero private keys).
- `GET /api/v1/audit/keys` — List public Ed25519 signing keys only.

## Phase 5 — Risk Intelligence & Advisory Explanations
- `POST /api/v1/explanations` — Generate an optional, strictly advisory Gemini explanation for an `ACTION`, `EVALUATION`, `APPROVAL`, or `AUDIT_VERIFICATION` target (`policy:read`).
- `GET /api/v1/actions/:actionId/explanation` — Fetch an advisory explanation for a tenant-scoped action (`?optIn=false` to skip AI).
- `GET /api/v1/actions/:actionId/risk` — Fetch the deterministic risk breakdown for a tenant-scoped action (`authoritativeForAuthorization: false`).
- `GET /api/v1/risk/summary` — Fetch aggregated tenant risk band summary (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`).

## Phase 6 — Operations Dashboard & MANDATE Arena
- `GET /api/v1/dashboard/overview` — Real organization-scoped operational metrics, recent audit events, latest checkpoint, and recent Arena runs.
- `GET /api/v1/dashboard/activity` — Paginated, filterable action activity (`decision`, `status`, `agentId`, `toolSlug`, `riskLevel`, `dateFrom`, `dateTo`).
- `GET /api/v1/dashboard/risk-summary` — Aggregated tenant risk band summary.
- `GET /api/v1/arena/scenarios` — List all 10 adversarial MANDATE Arena scenario definitions.
- `POST /api/v1/arena/runs` — Execute a live Arena scenario through real backend services (rate-limited, strict schema).
- `GET /api/v1/arena/runs` — List persisted Arena run history and derived security metrics.
- `GET /api/v1/arena/runs/:runId` — Fetch a tenant-scoped Arena run record.
- `GET /api/v1/arena/runs/:runId/evidence` — Fetch linked action, evaluation, risk, approval, and timeline evidence for an Arena run.


## Phase 7.2 API Security Updates (`v1.0.0-rc.2`)
- **Global JSON Body Limit (`F-14`):** All JSON endpoints enforce a `256 KiB` UTF-8 byte cap via bounded stream reading (`413 PAYLOAD_TOO_LARGE`), require `application/json` when `Content-Type` is provided (`415 UNSUPPORTED_MEDIA_TYPE`), and return `400 INVALID_JSON` on malformed payloads.
- **Revocable Sessions (`F-11`):** `POST /api/v1/auth/logout` revokes the server-side `user_sessions` row (`{ status: "signed_out", revoked: true }`) and sets `Cache-Control: no-store`. Subsequent requests using a revoked token return `401 SESSION_REVOKED`.
- **Auth Rate-Limit Headers (`F-07`):** `429 AUTH_RATE_LIMITED` responses include a `Retry-After` header (in seconds).
- **Health Version:** `GET /api/v1/health` reports `version: "1.0.0-rc.2"`.
