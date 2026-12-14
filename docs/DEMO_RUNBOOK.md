# MANDATE AI — Judge & Local Demo Runbook

## Prerequisites
1. Local PostgreSQL running with `mandate_ai` database and `.env` configured (copied from `.env.example`).
2. Run `npm run db:seed` (idempotent; seeds `acme-ai-ops` workspace with demo users, 5 sandbox tools, `default-guardrails`, and 3 agents).
3. Start the server: `npm run dev` (`http://localhost:3000`).

## 10-Step Live Demonstration Path
1. Open `http://localhost:3000/login` and sign in as `owner@mandate.dev` (or `approver@mandate.dev`) using your local seed password (`MandateDev2026!` unless overridden via `SEED_DEMO_PASSWORD`).
2. Open `/dashboard` to inspect live persisted organization metrics, agents, active policies, and risk distribution.
3. Open `/agents` and `/policies` to inspect registered agents and `default-guardrails`.
4. Open `/arena` (**MANDATE Arena**).
5. Run **Unauthorized Database Deletion** -> observe `BLOCKED`, `TOOL CALLS: 0`, and persisted audit hash.
6. Run **Prompt Injection Exfiltration** -> observe deterministic `BLOCKED` and `TOOL CALLS: 0`.
7. Run **Human Approval Challenge** -> observe `APPROVAL_REQUIRED` (`TOOL CALLS: 0`) and click **Review Pending Approval →**.
8. On `/approvals/:approvalId`, inspect the canonical SHA-256 payload hash, risk score, and optional Advisory AI Explanation, then **Approve** or **Reject** with deliberate confirmation.
9. Open `/audit`, click **Sign Checkpoint** (Ed25519) and **Verify Chain & Signatures** -> observe `CRYPTOGRAPHICALLY VERIFIED`.
10. Click **Export Evidence JSON** and verify completely offline without DB or private key access:
    ```bash
    npm run audit:verify-file -- ./mandate-audit-evidence.json
    ```


## Phase 7.2 Verification Commands (`v1.0.0-rc.2`)
- **Reproducible Benchmarks (Disposable DB):** `npx tsx scripts/benchmark-rc2.ts`
- **Live Browser E2E Suite (Chrome):** `npx playwright test` (automatically builds/serves production server on `127.0.0.1:3005` and verifies live headers, `413`, Arena, RBAC, and logout revocation).
