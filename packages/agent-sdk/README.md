# `@mandate/agent-sdk`

Typed TypeScript SDK for autonomous AI agents integrating with the **MANDATE AI Action Gateway**.

> **Security Notice:** Use `@mandate/agent-sdk` strictly in server-side agent runtimes. Never embed privileged agent credentials (`mdt_ag_*`) in browser bundles or client storage. A client-side SDK response is never proof of authorization.

## Installation (Workspace / Local Build)

```bash
npm run build --workspace=@mandate/agent-sdk
```

## Quick Start

```ts
import { MandateClient } from "@mandate/agent-sdk";

const mandate = new MandateClient({
  baseUrl: process.env.MANDATE_BASE_URL!,
  agentCredential: process.env.MANDATE_AGENT_CREDENTIAL!,
  timeoutMs: 10_000,
  maxRetries: 1,
});

const result = await mandate.execute({
  tool: "create_support_ticket",
  action: "create",
  input: {
    customerId: "cust-1001",
    subject: "Unable to access sandbox ledger",
    priority: "MEDIUM",
  },
  idempotencyKey: "ticket-001",
  correlationId: "trace-001",
});

if (result.status === "EXECUTED") {
  console.log("Executed:", result.execution?.outputSummary);
} else if (result.status === "REQUIRES_APPROVAL") {
  console.log("Awaiting human approval:", result.approvalId);
} else if (result.status === "DENIED") {
  console.log("Denied:", result.decisionReason);
}
```

## Network Uncertainty Recovery

If a network error occurs during `execute()`, do not generate a new `idempotencyKey` blindly. Recover the original action first:

```ts
const existing = await mandate.findActionByIdempotencyKey("ticket-001");
```

See [examples/basic-usage.ts](examples/basic-usage.ts) and [docs/SDK_INTEGRATION.md](../../docs/SDK_INTEGRATION.md).
