# MANDATE AI — Release Notes (`v1.0.0-rc.1`)

**Status:** Locally Verified Release Candidate (not publicly deployed, not published to npm).  
**Tagline:** *Every AI action must earn permission.*

## Highlights
- **Identity, Tenancy & RBAC (Phase 1):** Human registration/login (`scrypt` + HMAC-SHA256 `HttpOnly` sessions + CSRF origin checks + auth rate limiting), organization memberships with anti-escalation RBAC (`OWNER`, `ADMIN`, `APPROVER`, `ANALYST`, `VIEWER`), agent registry, and revocable/rotatable agent credentials (`mdt_ag_*`).
- **Deterministic Policy Engine (Phase 2):** Constrained `.strict()` JSON DSL with 10 typed operators, prototype-pollution guards, immutable published versions, atomic activation, and strict `EXPLICIT_DENY > REQUIRE_APPROVAL > EXPLICIT_ALLOW > DEFAULT_DENY` precedence.
- **Action Gateway & Sandbox Tools (Phase 3):** Enforced lifecycle state machine, DB-backed idempotency & concurrency single-claim execution, per-agent tool allowlists & rate limits, 6 synthetic sandbox tools, bounded timeouts, and fail-closed enforcement.
- **Human Approvals & Ed25519 Audit (Phase 4):** Hash-bound single-use approvals, live expiry & full-policy-set drift protection, per-tenant SHA-256 hash chain, Ed25519 signed checkpoints with key rotation, and offline CLI verifier (`npm run audit:verify-file`).
- **Gemini Advisory Intelligence, Risk Engine & SDK (Phase 5):** Server-side `@google/genai` explanations with secret redaction, `<UNTRUSTED_CONTEXT_DATA>` delimiters, strict Zod output validation, graceful `UNAVAILABLE` degradation, conservative 0–100 deterministic risk engine, and buildable `@mandate/agent-sdk` (`MandateClient`).
- **MANDATE Arena & Security Operations Dashboard (Phase 6):** 10 live adversarial scenarios executing against real backend services with instrumented tool invocation counters, plus real PostgreSQL-backed Dashboard, Agents, Policies, Approvals, Actions, and Audit pages.
- **Phase 7 Hardening:** HTTP security headers (`X-Frame-Options: DENY`, `CSP frame-ancestors 'none'`, `nosniff`), auth/agent/Gemini/Arena rate limiting, full-policy-set drift checks, key-ID path-traversal & overwrite guards, and scratch-DB migration verification.

## Known Limitations (Pre-Production)
- Local Ed25519 key storage (`.mandate-keys/`) is for local development only; production requires KMS/HSM and external WORM checkpoint anchoring.
- Stateless 12h session tokens are cleared from cookies on logout; server-side session revocation (`jti` store) is recommended before multi-user production.
- In-memory rate-limit windows are single-node only; multi-node production requires Redis/PostgreSQL backing.
- Sandbox tools run in-process on synthetic fixtures (not OS/container/Wasm isolation).
- `npm audit --omit=dev` reports semver-major advisories in Next 15 / Zod 3 (0 critical in production runtime); scheduled for post-RC major upgrade.
