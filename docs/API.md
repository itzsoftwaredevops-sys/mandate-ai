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
- `POST /api/v1/actions/execute` — Full gateway enforcement + sandbox execution (`200` executed, `202` requires approval, `403` denied, `409` idempotency payload mismatch, `502` sandbox failure/timeout).
- `GET /api/v1/actions` — List tenant-scoped actions (human or agent scoped to self).
- `GET /api/v1/actions/:actionId` — Get action request with evaluation, risk, and execution summary.
- `GET /api/v1/actions/:actionId/execution` — Get persisted `ExecutionRecord` for an action.
