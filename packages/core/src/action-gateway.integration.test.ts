import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { verifyAuditChain } from "@mandate/audit-engine";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { ActionGateway } from "./action-gateway";
import { IdentityService } from "./identity-service";
import { PrismaIdentityStore } from "./identity-store";
import { PolicyService } from "./policy-service";
import {
  defaultSandboxToolRegistry,
  SandboxToolRegistry,
  type SandboxToolDefinition,
} from "./sandbox-tools";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL);
const TEST_SECRET = "pg-phase3-gateway-integration-secret-32-chars";

describe.skipIf(!hasDb)("ActionGateway + PostgreSQL live integration tests (Phase 3)", () => {
  const prisma = new PrismaClient();
  const identityService = new IdentityService(new PrismaIdentityStore(prisma), TEST_SECRET);
  const policyService = new PolicyService(prisma);

  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it("Enforces auth, policy decisions, idempotency, concurrency, fail-closed, timeouts, tool errors, tenant isolation, and audit chain", async () => {
    // Bootstrap Org A & Org B
    const regA = await identityService.registerUser({
      name: "Gateway Owner A",
      email: `gw-owner-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Gateway Org A ${runId}`,
      organizationSlug: `pg-gw-a-${runId}`,
    });
    createdOrgIds.push(regA.organization.id);
    createdUserIds.push(regA.user.id);

    const regB = await identityService.registerUser({
      name: "Gateway Owner B",
      email: `gw-owner-b-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Gateway Org B ${runId}`,
      organizationSlug: `pg-gw-b-${runId}`,
    });
    createdOrgIds.push(regB.organization.id);
    createdUserIds.push(regB.user.id);

    const ownerA = await identityService.resolveSession(regA.sessionToken);
    const ownerB = await identityService.resolveSession(regB.sessionToken);

    // Register agent + issue credential in Org A
    const agentA = await identityService.createAgent(ownerA, {
      name: "Gateway Test Agent",
      slug: `gw-agent-${runId}`,
      roles: ["finance", "support"],
      allowedToolSlugs: [
        "read_customer_record",
        "search_documents",
        "create_support_ticket",
        "update_customer_status",
        "simulate_payment",
        "test_timeout_tool",
        "test_failing_tool",
      ],
      rateLimitPerMinute: 60,
      dailyQuota: 1000,
    });
    const credA = await identityService.issueAgentCredential(ownerA, agentA.id, {
      label: "gw-primary",
    });

    // Scenarios 2, 3, 4: Auth checks (invalid, revoked, suspended)
    await expect(identityService.authenticateAgentToken("mdt_ag_invalid")).rejects.toThrow(
      /Invalid agent credential/
    );
    const credRevoked = await identityService.issueAgentCredential(ownerA, agentA.id, {
      label: "gw-revoked",
    });
    await identityService.revokeAgentCredential(ownerA, agentA.id, credRevoked.credential.id);
    await expect(identityService.authenticateAgentToken(credRevoked.rawToken)).rejects.toThrow(
      /revoked/i
    );

    await identityService.updateAgent(ownerA, agentA.id, { status: "SUSPENDED" });
    await expect(identityService.authenticateAgentToken(credA.rawToken)).rejects.toThrow(
      /not active/i
    );
    await identityService.updateAgent(ownerA, agentA.id, { status: "ACTIVE" });

    const authedAgentA = await identityService.authenticateAgentToken(credA.rawToken);

    // Build custom registry wrapping builtin tools + instrumented test handlers for counting, timeout, and failure
    let executionCount = 0;
    const countedReadTool: SandboxToolDefinition = {
      ...defaultSandboxToolRegistry.get("read_customer_record")!,
      async execute(input, ctx) {
        executionCount += 1;
        return defaultSandboxToolRegistry.get("read_customer_record")!.execute(input, ctx);
      },
    };
    const timeoutTool: SandboxToolDefinition = {
      id: "test_timeout_tool",
      name: "Timeout Test Tool",
      description: "Sleeps longer than timeoutMs",
      category: "INTERNAL_API",
      requiredPermissions: [],
      timeoutMs: 60,
      permissionSensitivity: 0.1,
      dataSensitivity: 0.1,
      reversibilityRisk: 0.1,
      inputSchema: z.object({}).strict(),
      outputSchema: z.object({ ok: z.boolean() }).strict(),
      async execute() {
        await new Promise((r) => setTimeout(r, 250));
        return { output: { ok: true }, summary: "late" };
      },
    };
    const failingTool: SandboxToolDefinition = {
      id: "test_failing_tool",
      name: "Failing Test Tool",
      description: "Throws internal error",
      category: "INTERNAL_API",
      requiredPermissions: [],
      timeoutMs: 1000,
      permissionSensitivity: 0.1,
      dataSensitivity: 0.1,
      reversibilityRisk: 0.1,
      inputSchema: z.object({}).strict(),
      outputSchema: z.object({ ok: z.boolean() }).strict(),
      async execute() {
        throw new Error("Sensitive internal database detail should never leak");
      },
    };

    const customRegistry = new SandboxToolRegistry([
      countedReadTool,
      defaultSandboxToolRegistry.get("search_documents")!,
      defaultSandboxToolRegistry.get("create_support_ticket")!,
      defaultSandboxToolRegistry.get("update_customer_status")!,
      defaultSandboxToolRegistry.get("simulate_payment")!,
      timeoutTool,
      failingTool,
    ]);

    const gateway = new ActionGateway(prisma, { registry: customRegistry });

    // Scenario 10: Missing policy never executes (fail-closed)
    const noPolicyRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "read_customer_record",
      action: "read",
      input: { customerId: "cust-1001" },
      idempotencyKey: `idem-nopol-${runId}`,
    });
    expect(noPolicyRes.decision).toBe("DENY");
    expect(noPolicyRes.status).toBe("DENIED");
    expect(noPolicyRes.executed).toBe(false);
    expect(executionCount).toBe(0);

    // Create, publish, and activate Org A policy
    const pol = await policyService.createPolicy(ownerA, {
      name: "Gateway Phase 3 Policy",
      slug: `gw-pol-${runId}`,
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "allow-read-search-ticket",
            name: "Allow harmless sandbox tools",
            effect: "ALLOW",
            priority: 100,
            enabled: true,
            tools: [
              "read_customer_record",
              "search_documents",
              "create_support_ticket",
              "test_timeout_tool",
              "test_failing_tool",
            ],
            conditions: [],
            explanation: "Harmless sandbox operation allowed.",
          },
          {
            id: "deny-update-status",
            name: "Deny unauthorized customer status mutation",
            effect: "DENY",
            priority: 900,
            enabled: true,
            tools: ["update_customer_status"],
            conditions: [],
            explanation: "Customer status mutation is denied.",
          },
          {
            id: "approve-high-payment",
            name: "Require approval for simulated payments > $1,000",
            effect: "REQUIRE_APPROVAL",
            priority: 500,
            enabled: true,
            tools: ["simulate_payment"],
            conditions: [{ field: "params.amount", operator: "greater_than", value: 1000 }],
            explanation: "High-value simulated payment requires approval.",
          },
          {
            id: "allow-small-payment",
            name: "Allow small simulated payment <= $1,000",
            effect: "ALLOW",
            priority: 100,
            enabled: true,
            tools: ["simulate_payment"],
            conditions: [{ field: "params.amount", operator: "less_than_or_equal", value: 1000 }],
            explanation: "Small simulated payment allowed.",
          },
        ],
      },
    });
    await policyService.publishPolicy(ownerA, pol.policy.id, { versionId: pol.version.id });
    await policyService.activatePolicy(ownerA, pol.policy.id, { versionId: pol.version.id });

    // Scenario 5: Unknown tool is rejected
    await expect(
      gateway.executeAction(authedAgentA, {
        toolSlug: "shell.exec_arbitrary",
        action: "run",
        input: {},
        idempotencyKey: `idem-unk-${runId}`,
      })
    ).rejects.toThrow(/Unknown or unregistered sandbox tool/);

    // Scenario 6 & 16: Invalid tool payload, prototype pollution, and client override attempt rejected
    await expect(
      gateway.executeAction(authedAgentA, {
        toolSlug: "read_customer_record",
        action: "read",
        input: { unexpectedField: 123 },
        idempotencyKey: `idem-badin-${runId}`,
      })
    ).rejects.toThrow(/input validation failed/i);

    await expect(
      gateway.executeAction(authedAgentA, {
        toolSlug: "read_customer_record",
        action: "read",
        input: { customerId: "cust-1001" },
        idempotencyKey: `idem-override-${runId}`,
        decision: "ALLOW",
        policyVersion: "999",
      })
    ).rejects.toThrow();

    const protoPayload = JSON.parse(
      `{"toolSlug":"read_customer_record","action":"read","idempotencyKey":"idem-proto-${runId}","input":{"customerId":"cust-1001","__proto__":{"admin":true}}}`
    );
    await expect(gateway.executeAction(authedAgentA, protoPayload)).rejects.toThrow(
      /Unsafe or invalid action payload/
    );

    // Scenario 7 (Acceptance A): Explicit ALLOW executes sandbox tool once
    const allowKey = `idem-allow-${runId}`;
    const allowRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "read_customer_record",
      action: "read",
      input: { customerId: "cust-1001" },
      idempotencyKey: allowKey,
    });
    expect(allowRes.decision).toBe("ALLOW");
    expect(allowRes.status).toBe("EXECUTED");
    expect(allowRes.executed).toBe(true);
    expect(allowRes.idempotentReplay).toBe(false);
    expect(allowRes.execution?.status).toBe("SUCCEEDED");
    expect(executionCount).toBe(1);

    // Scenario 12 (Acceptance D): Same idempotency key + same payload does NOT execute twice
    const replayRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "read_customer_record",
      action: "read",
      input: { customerId: "cust-1001" },
      idempotencyKey: allowKey,
    });
    expect(replayRes.actionRequestId).toBe(allowRes.actionRequestId);
    expect(replayRes.idempotentReplay).toBe(true);
    expect(executionCount).toBe(1);

    // Scenario 13 (Acceptance E): Same idempotency key + modified payload is rejected
    await expect(
      gateway.executeAction(authedAgentA, {
        toolSlug: "read_customer_record",
        action: "read",
        input: { customerId: "cust-1002" },
        idempotencyKey: allowKey,
      })
    ).rejects.toThrow(/different action payload/i);

    // Scenario 14: Concurrent duplicate requests produce at most one execution
    const concKey = `idem-conc-${runId}`;
    const [c1, c2, c3] = await Promise.all([
      gateway.executeAction(authedAgentA, {
        toolSlug: "read_customer_record",
        action: "read",
        input: { customerId: "cust-1002" },
        idempotencyKey: concKey,
      }),
      gateway.executeAction(authedAgentA, {
        toolSlug: "read_customer_record",
        action: "read",
        input: { customerId: "cust-1002" },
        idempotencyKey: concKey,
      }),
      gateway.executeAction(authedAgentA, {
        toolSlug: "read_customer_record",
        action: "read",
        input: { customerId: "cust-1002" },
        idempotencyKey: concKey,
      }),
    ]);
    expect(c1.actionRequestId).toBe(c2.actionRequestId);
    expect(c2.actionRequestId).toBe(c3.actionRequestId);
    expect(executionCount).toBe(2); // Exactly +1 from the 3 concurrent requests
    const concExecRecords = await prisma.executionRecord.count({
      where: { actionRequestId: c1.actionRequestId },
    });
    expect(concExecRecords).toBe(1);

    // Scenario 8 (Acceptance B): Explicit DENY never executes
    const denyRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "update_customer_status",
      action: "update",
      input: { customerId: "cust-1001", status: "PAUSED" },
      idempotencyKey: `idem-deny-${runId}`,
    });
    expect(denyRes.decision).toBe("DENY");
    expect(denyRes.status).toBe("DENIED");
    expect(denyRes.executed).toBe(false);
    expect(denyRes.execution).toBeNull();

    // Scenario 9 (Acceptance C): REQUIRE_APPROVAL never executes
    const approveRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "simulate_payment",
      action: "transfer",
      input: { amount: 25000, currency: "USD", recipient: "acme-sandbox" },
      idempotencyKey: `idem-approve-${runId}`,
    });
    expect(approveRes.decision).toBe("REQUIRE_APPROVAL");
    expect(approveRes.status).toBe("REQUIRES_APPROVAL");
    expect(approveRes.executed).toBe(false);
    expect(approveRes.execution).toBeNull();

    // Scenario 11: Policy evaluation error fails closed and never executes
    const failingEvalGateway = new ActionGateway(prisma, {
      registry: customRegistry,
      policyEvaluator: () => {
        throw new Error("Simulated policy engine crash");
      },
    });
    const evalErrRes = await failingEvalGateway.executeAction(authedAgentA, {
      toolSlug: "read_customer_record",
      action: "read",
      input: { customerId: "cust-1001" },
      idempotencyKey: `idem-evalerr-${runId}`,
    });
    expect(evalErrRes.decision).toBe("DENY");
    expect(evalErrRes.status).toBe("DENIED");
    expect(evalErrRes.executed).toBe(false);
    expect(executionCount).toBe(2);

    // Scenario 17: Tool timeout is handled safely
    const timeoutRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "test_timeout_tool",
      action: "run",
      input: {},
      idempotencyKey: `idem-timeout-${runId}`,
    });
    expect(timeoutRes.status).toBe("FAILED");
    expect(timeoutRes.executed).toBe(false);
    expect(timeoutRes.execution?.errorCode).toBe("EXECUTION_TIMEOUT");

    // Scenario 18: Sandbox tool failure is persisted safely without leaking raw stack/error
    const failRes = await gateway.executeAction(authedAgentA, {
      toolSlug: "test_failing_tool",
      action: "run",
      input: {},
      idempotencyKey: `idem-fail-${runId}`,
    });
    expect(failRes.status).toBe("FAILED");
    expect(failRes.executed).toBe(false);
    expect(failRes.execution?.errorCode).toBe("SANDBOX_TOOL_ERROR");
    expect(failRes.execution?.errorMessage).not.toContain("Sensitive internal database detail");

    // Scenario 15: Cross-tenant action access is rejected
    await expect(
      gateway.getAction({ kind: "human", human: ownerB }, allowRes.actionRequestId)
    ).rejects.toThrow(/Action request not found/);
    await expect(
      gateway.getActionExecution({ kind: "human", human: ownerB }, allowRes.actionRequestId)
    ).rejects.toThrow(/Action request not found/);

    // Scenario 19: Audit hash chain integrity verified for Org A
    const auditEvents = await prisma.auditEvent.findMany({
      where: { organizationId: regA.organization.id },
      orderBy: { sequenceNumber: "asc" },
    });
    expect(auditEvents.length).toBeGreaterThanOrEqual(10);
    const chain = verifyAuditChain(
      auditEvents.map((e) => ({
        id: e.id,
        organizationId: e.organizationId,
        sequenceNumber: e.sequenceNumber,
        eventType: e.eventType,
        actorType: e.actorType,
        actorId: e.actorId,
        resourceType: e.resourceType,
        resourceId: e.resourceId,
        payload: e.payloadJson as Record<string, unknown>,
        createdAtIso: e.createdAt.toISOString(),
        previousHash: e.previousHash,
        eventHash: e.eventHash,
      }))
    );
    expect(chain.valid).toBe(true);
    expect(chain.errors).toEqual([]);
  });
});
