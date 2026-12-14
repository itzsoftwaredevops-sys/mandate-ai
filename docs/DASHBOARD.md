# MANDATE AI — Security Operations Dashboard

## 1. Real Persisted Data Only

All dashboard metrics (`GET /api/v1/dashboard/overview`, `GET /api/v1/dashboard/activity`, `GET /api/v1/dashboard/risk-summary`) are computed live from tenant-scoped PostgreSQL aggregates using parallel indexed queries (`Promise.all`, zero N+1 queries):
- **Agents:** Total, `ACTIVE`, `SUSPENDED`, `REVOKED`.
- **Actions:** Total, `EXECUTED`, `DENIED`, `FAILED`, `REQUIRES_APPROVAL`.
- **Approvals:** Live `PENDING` (`expiresAt > now`), `APPROVED`/`CONSUMED`, `REJECTED`.
- **Risk Intelligence:** Average score and `LOW` / `MODERATE` / `HIGH` / `CRITICAL` band counts (`authoritativeForAuthorization: false`).
- **Audit & Arena:** Recent hash-chained audit events, latest Ed25519 checkpoint, and recent Arena runs.

## 2. Application Navigation

- `/dashboard` — Security Operations Overview
- `/arena` — MANDATE Arena (10 live adversarial scenarios + run history)
- `/agents` — Registered Agents Registry
- `/policies` — Deterministic Governance Policies
- `/approvals` & `/approvals/:approvalId` — Approval Center & Detail (with deliberate confirmation + opt-in Advisory AI Explanation)
- `/actions` — Filterable Action Gateway Telemetry
- `/audit` — Append-Only Audit Events, Ed25519 Checkpoints, Integrity Verification & Export
- `/login` — Operator Sign-In
