# MANDATE AI — Deterministic Policy Engine & Policy Management API

## 1. Decision Precedence Rules

The deterministic evaluator (`@mandate/policy-engine`) is the sole authorization authority and returns exactly one of `ALLOW`, `DENY`, or `REQUIRE_APPROVAL`:

1. **Unpublished / Inactive Gate:** Policies not in `ACTIVE` status, or versions not in `PUBLISHED` + `isActive = true` state, are skipped and can never authorize actions.
2. **Disabled Rules Ignored:** Rules with `enabled: false` are recorded in the trace as `SKIPPED_DISABLED` and ignored.
3. **Explicit `DENY` Always Wins:** Any matching `DENY` rule overrides all `REQUIRE_APPROVAL` and `ALLOW` rules, regardless of `priority`.
4. **`REQUIRE_APPROVAL` Overrides `ALLOW`:** Any matching `REQUIRE_APPROVAL` rule overrides all `ALLOW` rules, regardless of `priority`.
5. **Explicit `ALLOW`:** Applies only when at least one `ALLOW` rule matches and neither `DENY` nor `REQUIRE_APPROVAL` matched.
6. **Deny by Default:** When no rule matches, the engine returns `DENY` (`defaultDenied: true`, `precedenceApplied: "DEFAULT_DENY"`).

Priority (`0..10000`) orders rule evaluation and selects the winning explanation within the same effect tier, but can never bypass `DENY` or `REQUIRE_APPROVAL`.

---

## 2. Constrained Policy Rule Schema (v1.0)

Every policy document is strictly validated with Zod (`.strict()`) and safety guards before saving, publishing, or evaluating:
- Max size: `128 KB` (`131,072` bytes)
- Max nesting depth: `10`
- Max rules: `200` (unique `id` per document), max `50` conditions per rule
- Rejects prototype-pollution keys (`__proto__`, `constructor`, `prototype`), unknown operators, invalid operand types, and unexpected properties
- Zero `eval()`, `Function()`, or arbitrary JavaScript execution

### Supported Condition Operators

| Operator | Expected Operand Type | Semantics |
| --- | --- | --- |
| `equals` | `string \| number \| boolean \| null` | Strict equality (`===`) |
| `not_equals` | `string \| number \| boolean \| null` | Strict inequality (`!==`) |
| `in` | `(string \| number \| boolean)[]` | Actual value is in set |
| `not_in` | `(string \| number \| boolean)[]` | Actual value is not in set |
| `greater_than` | finite `number` | Numeric `>` |
| `greater_than_or_equal` | finite `number` | Numeric `>=` |
| `less_than` | finite `number` | Numeric `<` |
| `less_than_or_equal` | finite `number` | Numeric `<=` |
| `contains` | `string \| number \| boolean` | Case-insensitive substring or array membership |
| `exists` | `boolean` (default `true`) | Field presence (`!== undefined`) |

---

## 3. Example Policy Document

```json
{
  "version": "1.0",
  "defaultEffect": "DENY",
  "rules": [
    {
      "id": "deny-db-delete",
      "name": "Block destructive database deletions",
      "effect": "DENY",
      "priority": 1000,
      "enabled": true,
      "tools": ["db.delete_records", "db.drop_table"],
      "conditions": [],
      "explanation": "Destructive database operations are unconditionally denied."
    },
    {
      "id": "approve-high-value-payment",
      "name": "Require approval for simulated payments over $1,000",
      "effect": "REQUIRE_APPROVAL",
      "priority": 500,
      "enabled": true,
      "tools": ["payments.transfer"],
      "conditions": [
        { "field": "params.amount", "operator": "greater_than", "value": 1000 }
      ],
      "explanation": "Simulated transfers above $1,000 require human approval."
    },
    {
      "id": "allow-status-lookup",
      "name": "Allow read-only invoice status lookup",
      "effect": "ALLOW",
      "priority": 100,
      "enabled": true,
      "tools": ["finance.get_invoice_status"],
      "conditions": [],
      "explanation": "Read-only sandbox lookups are permitted."
    }
  ]
}
```

---

## 4. Policy Management REST API (`/api/v1`)

| Method & Endpoint | Required Permission | Purpose |
| --- | --- | --- |
| `POST /api/v1/policies` | `policy:write` | Create a new `DRAFT` policy and version 1 |
| `GET /api/v1/policies` | `policy:read` | List tenant policies |
| `GET /api/v1/policies/:policyId` | `policy:read` | Fetch policy + version history |
| `GET /api/v1/policies/:policyId/versions` | `policy:read` | List versions for a policy |
| `POST /api/v1/policies/:policyId/versions` | `policy:write` | Create a new immutable draft version (concurrency-safe) |
| `POST /api/v1/policies/:policyId/validate` | `policy:read` | Validate a candidate or latest policy document |
| `POST /api/v1/policies/:policyId/publish` | `policy:publish` | Publish a `DRAFT` version (permanently immutable) |
| `POST /api/v1/policies/:policyId/activate` | `policy:publish` | Atomically activate a `PUBLISHED` version |
| `POST /api/v1/policies/:policyId/archive` | `policy:publish` | Archive policy and deactivate its versions |
| `POST /api/v1/policies/evaluate` | `policy:read` or active Agent token | Deterministically evaluate an action, persist evaluation & audit event |
| `GET /api/v1/evaluations/:evaluationId` | `policy:read` | Retrieve persisted evaluation evidence |

### Sample Evaluation Request (`POST /api/v1/policies/evaluate`)

```json
{
  "agentId": "clx_agent_finance_01",
  "toolSlug": "payments.transfer",
  "action": "transfer",
  "parameters": {
    "amount": 25000,
    "currency": "USD",
    "recipient": "acme-cloud-sandbox"
  }
}
```

### Sample Evaluation Response (`200 OK`)

```json
{
  "evaluationId": "clx_eval_01",
  "evaluation": {
    "decision": "REQUIRE_APPROVAL",
    "policyId": "clx_pol_default",
    "policyVersionId": "clx_polv_1",
    "policyVersionNumber": 1,
    "matchedRuleIds": ["approve-high-value-payment"],
    "explanation": "Simulated transfers exceeding $1,000 require human approval.",
    "defaultDenied": false,
    "precedenceApplied": "REQUIRE_APPROVAL",
    "contextHash": "8f3c...e91a",
    "evaluatedAt": "2026-12-14T02:15:00.000Z"
  },
  "risk": {
    "score": 82,
    "level": "CRITICAL"
  },
  "auditEvent": {
    "id": "clx_aud_01",
    "sequenceNumber": 4,
    "eventHash": "a1b2...f09c"
  }
}
```
