# MANDATE AI — Developer SDK Integration Guide

## 1. Configuration & Credential Hygiene
- Provide `baseUrl` and `agentCredential` (`mdt_ag_*`) via server-side environment variables.
- Credentials are transmitted exclusively via `Authorization: Bearer <token>` headers, never in URLs, and automatically redacted from all thrown `MandateSdkError` messages.
- The SDK provides **zero** direct sandbox execution or policy bypass methods.

## 2. Typed Action Outcomes
`mandate.execute()` returns a runtime-validated `ExecuteActionResult` preserving exact server-side lifecycle states:
- `EXECUTED` (`executed: true`) — authorized and executed once in the sandbox.
- `REQUIRES_APPROVAL` (`executed: false`, `approvalId`) — pending human approval; never reported as executed.
- `DENIED` (`executed: false`) — blocked by deterministic policy.
- `FAILED` (`executed: false`, `execution.errorCode`) — authorized, but sandbox tool timed out or errored.

## 3. Structured Error Classes
- `MandateAuthError` (`401`), `MandateAuthorizationError` (`403`), `MandateValidationError` (`400`/`404`/`422`), `MandateApprovalExpiredError` (`409`), `MandateIdempotencyConflictError` (`409`), `MandateRateLimitError` (`429`), `MandateTimeoutError`, `MandateNetworkError`, `MandateServerError` (`5xx`), `MandateUnexpectedResponseError`.

## 4. Safe Retries & Idempotency
- Retries occur only on transient `502`/`503`/`504` or network errors for `GET` requests, `evaluate()`, and `execute()` calls carrying an explicit `idempotencyKey` (never blind non-idempotent retries).
- On uncertain network failures, call `mandate.findActionByIdempotencyKey(key)` to inspect the original action state without creating duplicate side effects.

## 5. Runnable Example
See [packages/agent-sdk/examples/basic-usage.ts](../packages/agent-sdk/examples/basic-usage.ts).


## Phase 7.2 SDK Update (`v1.0.0-rc.2`)
- `@mandate/agent-sdk@1.0.0-rc.2` upgraded to `zod@^4.6.7` (resolving `GHSA-mrhx-c7xc-m3w5` in SDK runtime response validation) with zero public API breaking changes.
