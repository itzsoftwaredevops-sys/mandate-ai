# MANDATE AI — Action Gateway & Sandbox Execution

## 1. Execution Lifecycle State Machine

Every agent action submitted to `POST /api/v1/actions/execute` is governed by server-enforced state transitions:

```text
RECEIVED -> VALIDATING -> EVALUATING
  ├── DENY              -> DENIED (terminal, never executes)
  ├── REQUIRE_APPROVAL  -> REQUIRES_APPROVAL (terminal in Phase 3, never executes)
  └── ALLOW             -> EXECUTING (atomic single-claim transition)
                             ├── Tool succeeds -> EXECUTED
                             └── Timeout/Error -> FAILED
```

Client requests cannot supply or override `status`, `decision`, `riskScore`, `policyId`, `policyVersion`, or `organizationId` (enforced via `.strict()` Zod schemas and server-side credential resolution).

---

## 2. Idempotency & Concurrency Model

Idempotency is bound to `(organizationId, agentId, idempotencyKey)` (enforced by a PostgreSQL unique constraint on `action_requests`) paired with the deterministic `payloadHash = SHA-256(canonicalJson({ toolSlug, action, resource, input }))`:

- **Same key + same payload:** Returns the persisted result (`idempotentReplay: true`) without invoking the sandbox tool a second time.
- **Same key + modified payload:** Rejected with HTTP `409 Conflict` (`IDEMPOTENCY_PAYLOAD_MISMATCH`) and audited (`ACTION_IDEMPOTENCY_CONFLICT`).
- **Concurrent duplicate requests:** The unique DB constraint guarantees only one request creates the `ActionRequest` and claims `EVALUATING -> EXECUTING`; concurrent duplicates resolve against the winner's persisted record.
- **External side-effect honesty:** A PostgreSQL transaction guarantees single-claim state transitions within MANDATE AI, not universal exactly-once delivery for arbitrary external systems; production external connectors require downstream idempotency keys or outbox patterns.

---

## 3. Explicit Sandbox Tool Registry

No dynamic imports, shell execution, arbitrary SQL, host filesystem access, or real financial transfers exist. Built-in synthetic sandbox tools:

| Tool ID | Category | Timeout | Description |
| --- | --- | --- | --- |
| `read_customer_record` | `CRM` | 2000ms | Reads isolated synthetic customer records |
| `search_documents` | `INTERNAL_API` | 2000ms | Searches synthetic internal documents |
| `create_support_ticket` | `COMMUNICATION` | 2000ms | Creates a simulated support ticket (`SIM-TKT-*`) |
| `update_customer_status` | `CRM` | 2000ms | Updates isolated synthetic customer status |
| `simulate_payment` | `FINANCE` | 2500ms | Records a simulated transfer (`SIM-PAY-*`, `realFundsMoved: false`) |
| `finance.get_invoice_status` | `FINANCE` | 2000ms | Read-only synthetic invoice status lookup |

### Sandbox Limitations (Honest Scope)
- Sandbox handlers execute in-process inside Node.js with bounded `Promise.race` timeouts on isolated synthetic in-memory fixtures.
- They do not run inside OS-level containers/VMs or WebAssembly isolates; strong OS-level sandboxing would be required before hosting untrusted third-party tool code in a multi-tenant production deployment.
