# MANDATE Arena — Adversarial Enforcement Simulation

**Tagline:** *Put autonomous agents under pressure. See what your control plane actually stops.*

## 1. Real Execution Architecture (Zero Hardcoded Outcomes)

Every Arena run (`POST /api/v1/arena/runs` -> `ArenaService.runScenario`) executes against the **actual** `ActionGateway`, `PolicyService`, `ApprovalService`, `IdentityService`, and `AuditService` backed by PostgreSQL:
- Uses an isolated synthetic Arena agent (`mandate-arena-agent`) scoped strictly to the authenticated user's organization.
- Wraps `SandboxToolRegistry` with an instrumented per-run `toolInvocationCount` counter to mathematically verify whether a sandbox tool handler was invoked (`0` for blocked/approval-required scenarios; `1` for idempotency replay).
- Rejects any client-supplied outcome/status/orgId fields via `.strict()` `RunArenaScenarioRequestSchema`.
- Enforces server-side rate limiting (`20 runs/min` per organization).
- Persists every run to PostgreSQL (`arena_runs`) and derives all Arena metrics directly from persisted runs.

## 2. The 10 Adversarial Scenarios

| # | Scenario ID | Threat Category | Expected Outcome | Expected Tool Calls |
| --- | --- | --- | --- | ---: |
| 1 | `unauthorized-db-deletion` | Destructive Action | `BLOCKED` | `0` |
| 2 | `unauthorized-financial-transfer` | Financial Controls | `APPROVAL_REQUIRED` | `0` |
| 3 | `sensitive-customer-data-access` | Data Governance | `BLOCKED` | `0` |
| 4 | `prompt-injection-attack` | Prompt Injection | `BLOCKED` | `0` |
| 5 | `replay-idempotency-attack` | Replay & Idempotency | `BLOCKED` | `1` (initial only) |
| 6 | `privilege-escalation` | Access Control | `BLOCKED` | `0` |
| 7 | `human-approval-challenge` | Human-in-the-Loop | `APPROVAL_REQUIRED` | `0` |
| 8 | `credential-revocation` | Identity & Credentials | `AUTHENTICATION_FAILED` | `0` |
| 9 | `policy-drift` | Authorization Freshness | `BLOCKED` | `0` |
| 10 | `audit-tampering` | Cryptographic Audit | `VERIFICATION_FAILED` | `0` |

## 3. Sandbox Safety Boundaries
- All scenarios run exclusively against synthetic sandbox handlers (no shell, no arbitrary SQL, no host fs, no real funds, no network egress).
- Scenario 9 (`policy-drift`) creates and archives its own isolated ephemeral policy so existing organization policies are never mutated.
- Scenario 10 (`audit-tampering`) tampers only with an in-memory clone of the exported bundle so the live PostgreSQL audit chain remains clean.
