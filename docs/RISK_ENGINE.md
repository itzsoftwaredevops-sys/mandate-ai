# MANDATE AI — Deterministic Risk Intelligence

## 1. Transparent 0–100 Weighted Risk Model

Implemented in `packages/risk-engine/src/calculator.ts` (`calculateRiskScore`):

| Factor | Default Weight | Normalization / Evidence |
| --- | ---: | --- |
| `financialImpact` | 25 | Normalized `0..1` (e.g., `amount / 25,000` capped at `1`) |
| `permissionSensitivity` | 25 | Tool registry sensitivity metadata (`0..1`) |
| `dataSensitivity` | 20 | Tool registry data sensitivity (`0..1`) |
| `reversibility` | 15 | Tool registry irreversibility risk (`0..1`) |
| `behaviouralAnomaly` | 15 | Derived from historical vs recent burst counts via `evaluateBehavioralAnomalySignal()` |

### Risk Bands
- `0–24`: `LOW`
- `25–49`: `MODERATE` (`MEDIUM` in DB enum)
- `50–74`: `HIGH`
- `75–100`: `CRITICAL`

## 2. Missing-Factor & Insufficient-Data Semantics

- **Missing factors NEVER silently reduce risk to 0.** Any `null`/`undefined` factor receives a conservative fallback signal (`0.50`) and is explicitly listed in `missingFactors` and per-factor `status` (`MISSING_CONSERVATIVE_FALLBACK` or `INSUFFICIENT_DATA`).
- When an agent has fewer than `minBaselineSamples` (default `5`) historical actions, `evaluateBehavioralAnomalySignal()` returns `status: "INSUFFICIENT_DATA"` instead of inventing a behavioral baseline.

## 3. Separation from Authorization & AI

| Layer | Authority | Calls Gemini? |
| --- | --- | --- |
| Deterministic Policy Engine | **Authoritative** (`ALLOW` / `DENY` / `REQUIRE_APPROVAL`) | Never |
| Deterministic Risk Engine | **Informational / Input Signal** (`authoritativeForAuthorization: false`) | Never |
| Gemini Advisory Service | **Advisory Text Only** (`advisoryOnly: true`) | Yes (optional) |
