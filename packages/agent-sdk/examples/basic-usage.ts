import { MandateClient, MandateNetworkError } from "../src/index.js";

/**
 * Runnable example demonstrating MANDATE AI SDK usage against sandbox tools only.
 * Usage:
 *   MANDATE_BASE_URL=http://localhost:3000 MANDATE_AGENT_CREDENTIAL=mdt_ag_... npx tsx packages/agent-sdk/examples/basic-usage.ts
 */
async function main() {
  const baseUrl = process.env.MANDATE_BASE_URL ?? "http://localhost:3000";
  const agentCredential = process.env.MANDATE_AGENT_CREDENTIAL;

  if (!agentCredential) {
    console.log("Set MANDATE_AGENT_CREDENTIAL to run against a local MANDATE AI server.");
    return;
  }

  const mandate = new MandateClient({
    baseUrl,
    agentCredential,
    timeoutMs: 10_000,
    maxRetries: 1,
  });

  // 1. Execute an authorized sandbox action
  const allowed = await mandate.execute({
    tool: "search_documents",
    action: "search",
    input: { query: "policy" },
    idempotencyKey: `example-allow-${Date.now()}`,
    correlationId: "demo-trace-001",
  });
  console.log("Allowed outcome:", allowed.status, allowed.execution?.outputSummary);

  // 2. Handle a denied destructive/restricted action
  const denied = await mandate.execute({
    tool: "update_customer_status",
    action: "update",
    input: { customerId: "cust-1001", status: "PAUSED" },
    idempotencyKey: `example-deny-${Date.now()}`,
  });
  console.log("Denied outcome:", denied.status, denied.decisionReason);

  // 3. Handle an approval-required simulated payment
  const pendingKey = `example-approval-${Date.now()}`;
  const pending = await mandate.execute({
    tool: "simulate_payment",
    action: "transfer",
    input: { amount: 25000, currency: "USD", recipient: "acme-cloud-sandbox" },
    idempotencyKey: pendingKey,
  });
  console.log("Approval-required outcome:", pending.status, "approvalId:", pending.approvalId);

  // 4. Retrieve status safely after network uncertainty without duplicating side effects
  try {
    const recovered = await mandate.findActionByIdempotencyKey(pendingKey);
    console.log("Recovered action status:", recovered?.id, recovered?.status);
  } catch (err) {
    if (err instanceof MandateNetworkError) {
      console.error("Network error during recovery:", err.message);
    }
  }
}

void main();
