# MANDATE AI — Gemini Advisory Integration

## 1. Strict Advisory Authority Boundary

**Gemini explains. The deterministic control plane decides. The Action Gateway enforces. The audit system proves.**

- Gemini is strictly **server-side** (`packages/core/src/gemini-advisor.ts`) using Google's official `@google/genai` SDK.
- `GEMINI_API_KEY` is never exposed to browser bundles, SDK packages, API responses, logs, or audit events.
- Gemini **never** participates in authentication, policy evaluation, risk score computation, human approvals, tool execution, or audit verification.
- Every response carries `advisoryOnly: true` and `authoritative: false`.

## 2. Sanitization & Prompt-Injection Resistance

- `redactSensitivePatterns()` strips agent credentials (`mdt_ag_*`), Bearer tokens, PEM private keys, `scrypt$` hashes, session tokens, and Google API keys before sending context to Gemini.
- Total sanitized input is capped at `8,192` bytes.
- Untrusted fields are isolated inside `<UNTRUSTED_CONTEXT_DATA>...</UNTRUSTED_CONTEXT_DATA>` delimiters; system instructions explicitly prohibit treating data as instructions.
- Every model response is parsed and validated against `AdvisoryExplanationSchema` (strict Zod) and sanitized with `sanitizeModelText()` (strips `<script>` and HTML tags).

## 3. Graceful Degradation, Cost & Quota Controls

- The platform operates completely without `GEMINI_API_KEY`.
- Bounded `8,000ms` timeout, `600` max output tokens, `20 req/min` per-org server-side rate limit, `5 min` canonical-hash response cache, and explicit `optInAiExplanation` opt-out.
- When `GEMINI_API_KEY` is missing, rate-limited, times out, or returns invalid/malformed output, `GeminiAdvisorService` returns `{ status: "UNAVAILABLE", unavailableReason, advisoryOnly: true, authoritative: false, explanation: null }`—never fabricating a response and never failing open.
- **Cost & Quota Note:** Live Gemini calls incur Google AI API usage/quota per configured model (`GEMINI_MODEL`, default `gemini-2.5-flash`); caching, token caps, opt-in controls, and per-org rate limits bound usage, and no free quota is assumed.
