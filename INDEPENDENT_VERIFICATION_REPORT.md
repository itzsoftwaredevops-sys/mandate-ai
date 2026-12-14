# MANDATE AI — Independent Verification Report (`v1.0.0-rc.1`)

## Release-Candidate Verification Matrix (RC-01 through RC-15)

| Case | Requirement | Evidence / Test Suite | Result |
| --- | --- | --- | --- |
| **RC-01** | Authentication boundary | `policies-api.test.ts`, `actions-api.integration.test.ts`, `approvals-audit-api.integration.test.ts`, `arena-dashboard-api.integration.test.ts` (all verify `401` unauthenticated) | **PASS** |
| **RC-02** | Tenant boundary | `identity-prisma.integration.test.ts`, `policy-service.integration.test.ts`, `action-gateway.integration.test.ts`, `approvals-and-audit.integration.test.ts`, `arena-and-dashboard.integration.test.ts`, `rc-verification.integration.test.ts` | **PASS** |
| **RC-03** | Deterministic denial (0 tool calls) | `action-gateway.integration.test.ts`, `arena-and-dashboard.integration.test.ts` (`unauthorized-db-deletion`, `sensitive-customer-data-access`) | **PASS** |
| **RC-04** | Authorized execution + evidence | `action-gateway.integration.test.ts`, `actions-api.integration.test.ts`, `explanations-risk-api.integration.test.ts` | **PASS** |
| **RC-05** | Approval enforcement (0 tool calls pre-approval) | `approvals-and-audit.integration.test.ts`, `arena-and-dashboard.integration.test.ts` (`human-approval-challenge`) | **PASS** |
| **RC-06** | Approval binding (payload/agent/tool mismatch blocked) | `approvals-and-audit.integration.test.ts` | **PASS** |
| **RC-07** | Replay & idempotency protection | `action-gateway.integration.test.ts` (concurrent x3 -> 1 exec; payload swap -> 409), `approvals-and-audit.integration.test.ts` (`APPROVAL_ALREADY_CONSUMED`) | **PASS** |
| **RC-08** | Credential revocation & suspended agent | `identity-prisma.integration.test.ts`, `arena-and-dashboard.integration.test.ts` (`credential-revocation`) | **PASS** |
| **RC-09** | Policy drift (archived OR newly activated `DENY`) | `approvals-and-audit.integration.test.ts`, `arena-and-dashboard.integration.test.ts` (`policy-drift`), `rc-verification.integration.test.ts` (emergency `DENY` invalidates approval) | **PASS** |
| **RC-10** | Gemini isolation & prompt injection defense | `gemini-advisor.test.ts`, `arena-and-dashboard.integration.test.ts` (`prompt-injection-attack`), `rc-verification.integration.test.ts` (delimiter breakout + secret redaction) | **PASS** |
| **RC-11** | Cryptographic audit & offline CLI verifier | `ed25519.test.ts` (including subprocess `verify-cli.ts` exit 0 valid / exit 1 tampered), `approvals-and-audit.integration.test.ts` | **PASS** |
| **RC-12** | SDK network uncertainty recovery | `client.test.ts`, `explanations-risk-api.integration.test.ts` (`findActionByIdempotencyKey`) | **PASS** |
| **RC-13** | Arena integrity (no forged client outcomes) | `arena-and-dashboard.integration.test.ts` (`.strict()` rejects forged `actualOutcome`/`passed`), `rc-verification.integration.test.ts` (`VIEWER` blocked) | **PASS** |
| **RC-14** | Database consistency & scratch migration | Disposable DB `mandate_ai_rc_verify` applied all 5 migrations cleanly from scratch; `mandate_ai` intact | **PASS** |
| **RC-15** | Dashboard integrity | `arena-and-dashboard.integration.test.ts`, `rc-verification.integration.test.ts` (exact DB aggregates + `0` for cross-tenant org) | **PASS** |

## Reproduction Command

```bash
npm run db:validate && npm run test && npm run typecheck && npm run lint && npm run build
```
