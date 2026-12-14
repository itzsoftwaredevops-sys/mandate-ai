import { MandateApiError, MandateClient, MandateNetworkError } from "../src/index.js";

/**
 * Runnable SDK-to-Gateway demonstration (sandbox tools only; never prints credentials).
 *
 * Required env:
 *   MANDATE_AGENT_CREDENTIAL=<mdt_ag_...>
 * Optional env:
 *   MANDATE_BASE_URL=http://127.0.0.1:3000
 *
 * Run:
 *   npx tsx packages/agent-sdk/examples/basic-usage.ts
 */
async function main() {
  const baseUrl = process.env.MANDATE_BASE_URL ?? "http://127.0.0.1:3000";
  const agentCredential = process.env.MANDATE_AGENT_CREDENTIAL;

  if (!agentCredential) {
    console.error("Missing MANDATE_AGENT_CREDENTIAL. Set a scoped sandbox agent token (never log it).");
    process.exit(1);
  }

  const mandate = new MandateClient({
    baseUrl,
    agentCredential,
    timeoutMs: 10_000,
    maxRetries: 1,
  });

  const runTag = `${Date.now()}`;
  console.log(`=== MANDATE AI SDK-to-Gateway Live Demo (${baseUrl}) ===`);

  // Scenario A: Authorized sandbox action -> ALLOW -> EXECUTED
  const allowed = await mandate.execute({
    tool: "search_documents",
    action: "search",
    input: { query: "security policy" },
    idempotencyKey: `sdk-demo-allow-${runTag}`,
    correlationId: `demo-${runTag}`,
  });
  console.log("[Scenario A — Authorized]", {
    actionRequestId: allowed.actionRequestId,
    decision: allowed.decision,
    status: allowed.status,
    executed: allowed.executed,
    outputSummary: allowed.execution?.outputSummary ?? null,
  });

  // Scenario B: Prohibited action -> DENY (or 403 out-of-scope) -> 0 tool executions
  try {
    const denied = await mandate.execute({
      tool: "db.delete_records",
      action: "delete",
      input: { table: "customer_ledger", filter: "all" },
      idempotencyKey: `sdk-demo-deny-${runTag}`,
      correlationId: `demo-${runTag}`,
    });
    console.log("[Scenario B — Denied]", {
      actionRequestId: denied.actionRequestId,
      decision: denied.decision,
      status: denied.status,
      executed: denied.executed,
      reason: denied.decisionReason,
    });
  } catch (err) {
    if (err instanceof MandateApiError) {
      console.log("[Scenario B — Blocked at Gateway]", {
        statusCode: err.statusCode,
        apiCode: err.apiCode,
        executed: false,
      });
    } else {
      throw err;
    }
  }

  // Scenario C: Sensitive high-value simulated payment -> REQUIRES_APPROVAL -> 0 executions pre-approval
  const approvalKey = `sdk-demo-approval-${runTag}`;
  const pending = await mandate.execute({
    tool: "simulate_payment",
    action: "transfer",
    input: { amount: 25000, currency: "USD", recipient: "acme-cloud-sandbox" },
    idempotencyKey: approvalKey,
    correlationId: `demo-${runTag}`,
  });
  console.log("[Scenario C — Approval Required]", {
    actionRequestId: pending.actionRequestId,
    decision: pending.decision,
    status: pending.status,
    executed: pending.executed,
    approvalId: pending.approvalId ?? null,
    payloadHash: pending.payloadHash,
  });

  // Scenario D: Safe idempotent status lookup after network uncertainty
  try {
    const recovered = await mandate.findActionByIdempotencyKey(approvalKey);
    console.log("[Scenario D — Idempotent Status Recovery]", {
      found: Boolean(recovered),
      actionId: recovered?.id ?? null,
      status: recovered?.status ?? null,
    });
  } catch (err) {
    if (err instanceof MandateNetworkError) {
      console.error("Network error during status recovery:", err.message);
    } else {
      throw err;
    }
  }
}

main().catch((err) => {
  console.error("SDK demo failed:", err instanceof Error ? err.message : "Unknown error");
  process.exit(1);
});
