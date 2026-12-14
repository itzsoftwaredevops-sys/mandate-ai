# MANDATE AI — Threat Model

## 1. Assets to Protect
1. **Authorization Integrity**: Only actions permitted by active deterministic policies (and valid human approvals where required) may execute.
2. **Tenant Isolation**: Organizations must never read, modify, approve, or audit another organization's agents, policies, approvals, or logs.
3. **Agent Credentials & API Keys**: Raw secrets must never be stored in plaintext, logged, or leaked in error responses.
4. **Approval Binding**: Human approvals must apply strictly to the exact canonical payload, agent, tenant, and policy version reviewed, before expiry, and only once.
5. **Audit Log Integrity**: Audit events must be append-only, tamper-evident, and verifiable against independently signed checkpoints.

## 2. Threat Actors & Attack Vectors

| ID | Threat / Attack Vector | Mitigation in MANDATE AI |
| --- | --- | --- |
| T1 | **Direct Tool Bypass** — Agent or caller tries to invoke a sandbox tool directly without policy evaluation. | Tool executors are server-internal only, not exposed via HTTP routes or SDK; only `ActionGateway` invokes them after persisting a verified `ALLOW` or bound `APPROVED` state. |
| T2 | **Self-Authorization / Prompt Injection** — Prompt-injected agent attempts to pass `approved: true`, override risk score, or invoke a forbidden tool (e.g., `db.delete_table`, `crm.export_all`). | Gateway ignores any client-supplied decision/risk fields; deterministic policy engine evaluates from scratch; deny-by-default and explicit-deny-wins prevent escalation. |
| T3 | **Approval Payload Tampering** — Attacker obtains approval for a \$100 payment, then mutates payload to \$100,000 before execution. | Approval stores `payloadHash = SHA-256(canonicalJson(payload))`. Execution recomputes `payloadHash` and rejects any mismatch with HTTP 409 + audit event. |
| T4 | **Approval Replay & Expiry Abuse** — Attacker reuses an already-executed approval or submits an expired approval. | `approval_requests` enforces single-use atomic consumption (`consumedAt`) and strict `expiresAt > now()` check inside a DB transaction. |
| T5 | **Cross-Tenant Access (IDOR)** — Authenticated user or agent from Org A references an agentId, policyId, approvalId, or auditEventId belonging to Org B. | Every query is scoped by `organizationId` derived strictly from authenticated session/credential; composite unique keys and explicit tenant assertions return 404/403 without leaking existence. |
| T6 | **Credential Theft / Replay** — Leaked or revoked agent token used after revocation, or DB dump exposes plaintext tokens. | Agent credentials use random high-entropy tokens with short public prefix + salted cryptographic hash (`scrypt` / `SHA-256` with timing-safe compare). Revoked/expired credentials are rejected immediately. |
| T7 | **Policy Injection / RCE / Prototype Pollution** — Malicious policy attempts arbitrary code execution, oversized payloads, deep nesting DoS, or `__proto__` pollution. | Policies are constrained `.strict()` JSON ASTs validated by `validatePolicyDocument` (size <= 128 KB, depth <= 10, explicit prototype-key rejection, typed operator discriminated unions). No `eval`, `new Function`, or JS expressions ever execute. |
| T11 | **Draft / Inactive Policy Bypass & Version Races** — Attacker or race condition activates an unpublished draft, mutates a published policy, or creates duplicate version numbers. | Evaluator skips non-`ACTIVE`/non-`PUBLISHED` versions; `publishPolicy` uses atomic conditional `DRAFT -> PUBLISHED` updates; `activatePolicy` rejects non-`PUBLISHED` versions; `createPolicyVersion` uses `@@unique([policyId, versionNumber])` with transactional retry. |
| T12 | **Idempotency Replay / Payload Swap & Tool Execution Hang** — Duplicate concurrent requests trigger double execution, or attacker reuses an idempotency key with a mutated payload, or a slow tool hangs gateway workers. | Unique `(organizationId, agentId, idempotencyKey)` + canonical `payloadHash` verification (`409 IDEMPOTENCY_PAYLOAD_MISMATCH`), atomic `EVALUATING -> EXECUTING` state claim, explicit `SandboxToolRegistry`, and bounded `runWithTimeout` execution with safe error classification. |
| T8 | **Audit Tampering** — Compromised operator or DB modification alters or deletes historical audit rows. | Per-org sequential SHA-256 hash chain (`previousHash` -> `eventHash`) plus HMAC-SHA256 signed `audit_checkpoints` using server-side secret. `audit/verify` detects breaks, gaps, and signature mismatches. |
| T9 | **Rate Limit / Resource Exhaustion** — Runaway or malicious agent floods `/api/v1/actions/execute`. | Per-agent/per-org sliding-window rate limits + quota enforcement + idempotency key deduplication. |
| T10 | **AI Service Failure Fail-Open** — Gemini API outage or malformed output causes fallback to allow. | Gemini is strictly advisory for explanations/drafts. Policy evaluation never calls Gemini. Gemini errors degrade to deterministic text without affecting authorization. |

## 3. Non-Goals / Explicit Sandbox Boundaries (Hackathon Scope)
- All executable tools are **deterministic sandbox simulators** (no real bank transfers, no destructive production database mutations, no external side effects).
- Local development uses PostgreSQL; production deployment requires TLS termination, managed secret storage, and rotated HMAC/session secrets.
