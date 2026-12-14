# MANDATE AI — Phase 7 Security Remediation Log

All findings below were identified by the independent Phase 7 Security Reviewer subagent (`eec5533f-7fa8-406f-aeac-5d23cc5ca96d`) and remediated with regression tests prior to `v1.0.0-rc.1`:

| Finding | Severity | Remediation Implemented | Regression Evidence |
| --- | --- | --- | --- |
| **F-01:** `ActionGateway` did not enforce `allowedToolSlugs`, `rateLimitPerMinute`, or `dbTool.isEnabled` | HIGH | Enforced `allowedToolSlugs` (`403 TOOL_NOT_ALLOWED_FOR_AGENT`), `dbTool.isEnabled` (`409 TOOL_DEACTIVATED`), and per-agent `rateLimitPerMinute` (`429 AGENT_RATE_LIMITED` + audit event) in `packages/core/src/action-gateway.ts`. | `rc-verification.integration.test.ts` |
| **F-02:** Policy-drift check ignored newly activated `DENY` policies | HIGH | Updated `ApprovalService.approveRequest` and `ActionGateway.executeWithApproval` to compare the full sorted active published `policyVersionIds` set against `approval.policyVersionIds`, failing closed on any added or removed active policy. | `rc-verification.integration.test.ts` |
| **F-03:** `ArenaService.runScenario` permitted `VIEWER`/`ANALYST` to mutate state & inject real approvals | HIGH | Tightened RBAC in `packages/core/src/arena-service.ts` to require `policy:write` (`OWNER`/`ADMIN`). | `rc-verification.integration.test.ts` |
| **F-04:** `GeminiAdvisorService` instantiated per request, resetting rate limits & cache | HIGH | Converted `getRiskAndExplanationService()` and `getActionGateway()` to module singletons in `apps/web/src/lib/api-helpers.ts`. | Verified in code & route integration tests |
| **F-05:** Missing HTTP security headers (clickjacking/MIME sniffing) | HIGH | Added `headers()` in `apps/web/next.config.ts` (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `CSP frame-ancestors 'none'`). | Verified in Next.js production build |
| **F-06:** CSRF inverted token precedence & unprotected logout | HIGH | Updated `requireHumanSession()` to prioritize `Authorization: Bearer` over cookies before bypassing CSRF, and enforced `assertSameOriginForCookieAuth()` on `POST /api/v1/auth/logout`. | `api-helpers.test.ts` |
| **F-07:** No rate limiting on `/api/v1/auth/login` and `/api/v1/auth/register` | HIGH | Added `enforceAuthRateLimit()` (`20 attempts/min/IP`, `429 AUTH_RATE_LIMITED`) in `api-helpers.ts` and wired into login & register routes. | Verified in Next.js build & route tests |
| **F-08:** Ed25519 `keyId` path traversal & key overwrite on rotation | MEDIUM | Added strict `/^[a-zA-Z0-9_-]{3,64}$/` validation and rejected overwriting existing `keyId` rows (`409 KEY_ID_ALREADY_EXISTS`) in `packages/core/src/audit-service.ts`. | `rc-verification.integration.test.ts` |
| **F-09:** Gemini delimiter breakout (`</UNTRUSTED_CONTEXT_DATA>`) & incomplete redaction | MEDIUM | Stripped `</?UNTRUSTED_CONTEXT_DATA>` in `sanitizeExplanationContext` and expanded `redactSensitivePatterns` to cover JWTs (`eyJ...`), `AKIA...`, `ghp_...`, and `sk-...`. | `rc-verification.integration.test.ts` |
| **F-10:** `buildReplayResponse` spun on `APPROVED`/`REJECTED`/`EXPIRED` & unchecked `actionRequest` update | MEDIUM | Added `APPROVED`/`REJECTED`/`EXPIRED` to terminal replay states in `action-gateway.ts` and verified `actionUpdate.count === 1` in `approval-service.ts`. | `approvals-and-audit.integration.test.ts` |

### Documented Non-Blocking Limitations (Post-RC Production Hardening)
- **Stateless 12h sessions (`F-11`, MEDIUM):** Logout clears the `HttpOnly` cookie; server-side session revocation (`jti`/table) recommended for multi-user production.
- **Sync `scryptSync` (`F-12`, MEDIUM):** Protected by auth rate limiting for local/hackathon scale; migrate to async `crypto.scrypt` before high-concurrency production traffic.
- **Local Ed25519 key storage & in-memory rate limits (`F-13`, MEDIUM):** Suitable for single-node local/demo use; production requires KMS/HSM signing keys and Redis/DB-backed distributed rate limiting.
