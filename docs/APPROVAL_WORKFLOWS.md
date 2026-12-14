# MANDATE AI — Human Approval Workflows & Execution Binding

## 1. Approval Lifecycle State Machine

```text
ActionGateway (REQUIRE_APPROVAL)
  └── creates ApprovalRequest (PENDING, expiresAt = now + TTL)
        ├── Approve (OWNER / ADMIN / APPROVER) -> APPROVED (immutable decisionEvidenceHash)
        │     └── ActionGateway re-submission with approvalId:
        │           ├── Validates tenant, agent, tool, canonical payloadHash, expiry, active agent/tool/policy
        │           ├── Atomically consumes APPROVED -> CONSUMED (single-use)
        │           └── Executes sandbox tool -> EXECUTED or FAILED (separate from approval!)
        ├── Reject (OWNER / ADMIN / APPROVER)  -> REJECTED (permanently blocks execution)
        ├── Cancel (OWNER / ADMIN / APPROVER)  -> CANCELLED (permanently blocks execution)
        └── Time passes expiresAt              -> EXPIRED (enforced live on every check without cron)
```

## 2. Cryptographic & Deterministic Binding

Every approval binds strictly to:
1. `organizationId` (tenant isolation)
2. `agentId` (no cross-agent reuse)
3. `actionRequestId` (unique 1:1 relation)
4. `toolSlug` (no tool substitution)
5. `payloadHash` (`SHA-256(canonicalJson({ toolSlug, action, resource, input }))` — shared Phase 3 canonicalization)
6. `policyId` + `policyVersionId` (if policy version is archived/deactivated after approval, execution is rejected with `409 POLICY_CHANGED_SINCE_APPROVAL`)
7. `expiresAt` (checked live on both approval decision and gateway execution)

## 3. Separation of Approval & Execution
- Approval endpoints (`POST /api/v1/approvals/:approvalId/approve`) **never** execute sandbox tools.
- `ActionGateway` (`POST /api/v1/actions/execute`) remains the sole execution authority.
- Self-approval is prohibited by default (`requestedById === actor.userId` -> `403 SELF_APPROVAL_PROHIBITED`), and agents cannot call human approval endpoints (`401`).
