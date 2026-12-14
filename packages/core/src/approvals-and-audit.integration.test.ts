import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { verifyAuditEvidenceBundle } from "@mandate/audit-engine";
import { afterAll, describe, expect, it } from "vitest";
import { ActionGateway } from "./action-gateway";
import { ApprovalService } from "./approval-service";
import { AuditService, InMemoryEd25519KeyProvider } from "./audit-service";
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
const TEST_SECRET = "pg-phase4-approvals-audit-secret-32-chars";

describe.skipIf(!hasDb)("Phase 4 Approvals, Gateway Binding & Ed25519 Audit (Live PostgreSQL)", () => {
  const prisma = new PrismaClient();
  const identityService = new IdentityService(new PrismaIdentityStore(prisma), TEST_SECRET);
  const policyService = new PolicyService(prisma);

  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdKeyIds: string[] = [];

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdKeyIds.length > 0) {
      await prisma.auditSigningKey.deleteMany({ where: { keyId: { in: createdKeyIds } } });
    }
    await prisma.$disconnect();
  });

  it("Enforces complete approval lifecycle, binding, concurrency, expiry, RBAC, tenant isolation, and Ed25519 checkpoints", async () => {
    // Bootstrap Org A (OWNER, APPROVER, VIEWER) and Org B (OWNER)
    const regA = await identityService.registerUser({
      name: "P4 Owner A",
      email: `p4-owner-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p4-org-a-${runId}`,
    });
    const regApprover = await identityService.registerUser({
      name: "P4 Approver A",
      email: `p4-approver-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p4-appr-p-${runId}`,
    });
    const regViewer = await identityService.registerUser({
      name: "P4 Viewer A",
      email: `p4-viewer-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p4-view-p-${runId}`,
    });
    const regB = await identityService.registerUser({
      name: "P4 Owner B",
      email: `p4-owner-b-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p4-org-b-${runId}`,
    });

    createdOrgIds.push(
      regA.organization.id,
      regApprover.organization.id,
      regViewer.organization.id,
      regB.organization.id
    );
    createdUserIds.push(regA.user.id, regApprover.user.id, regViewer.user.id, regB.user.id);

    const ownerA = await identityService.resolveSession(regA.sessionToken);
    const ownerB = await identityService.resolveSession(regB.sessionToken);

    await identityService.addMember(ownerA, regA.organization.id, {
      email: regApprover.user.email,
      role: "APPROVER",
    });
    await identityService.addMember(ownerA, regA.organization.id, {
      email: regViewer.user.email,
      role: "VIEWER",
    });

    const approverA = await identityService.resolveSession(
      (
        await identityService.loginUser({
          email: regApprover.user.email,
          password: "PgTestPassword!2026",
          organizationId: regA.organization.id,
        })
      ).sessionToken
    );
    const viewerA = await identityService.resolveSession(
      (
        await identityService.loginUser({
          email: regViewer.user.email,
          password: "PgTestPassword!2026",
          organizationId: regA.organization.id,
        })
      ).sessionToken
    );

    // Create two agents in Org A
    const agent1 = await identityService.createAgent(ownerA, {
      name: "Finance Agent 1",
      slug: `p4-fin-1-${runId}`,
      roles: ["finance"],
      allowedToolSlugs: ["simulate_payment", "create_support_ticket"],
      rateLimitPerMinute: 60,
      dailyQuota: 1000,
    });
    const agent2 = await identityService.createAgent(ownerA, {
      name: "Finance Agent 2",
      slug: `p4-fin-2-${runId}`,
      roles: ["finance"],
      allowedToolSlugs: ["simulate_payment"],
      rateLimitPerMinute: 60,
      dailyQuota: 1000,
    });
    const cred1 = await identityService.issueAgentCredential(ownerA, agent1.id, { label: "k1" });
    const cred2 = await identityService.issueAgentCredential(ownerA, agent2.id, { label: "k2" });
    const authedAgent1 = await identityService.authenticateAgentToken(cred1.rawToken);
    const authedAgent2 = await identityService.authenticateAgentToken(cred2.rawToken);

    // Register simulate_payment in Org A DB tools table so we can test deactivation later
    await prisma.tool.create({
      data: {
        organizationId: regA.organization.id,
        slug: "simulate_payment",
        name: "Simulate Payment",
        category: "FINANCE",
        isEnabled: true,
        isSandboxOnly: true,
      },
    });

    // Active policy requiring approval for simulate_payment > $1,000
    const pol = await policyService.createPolicy(ownerA, {
      name: "P4 Payment Approval Policy",
      slug: `p4-pay-pol-${runId}`,
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "approve-large-pay",
            name: "Require approval > $1,000",
            effect: "REQUIRE_APPROVAL",
            priority: 500,
            enabled: true,
            tools: ["simulate_payment"],
            conditions: [{ field: "params.amount", operator: "greater_than", value: 1000 }],
            explanation: "Large simulated payment requires human approval.",
          },
        ],
      },
    });
    await policyService.publishPolicy(ownerA, pol.policy.id, { versionId: pol.version.id });
    await policyService.activatePolicy(ownerA, pol.policy.id, { versionId: pol.version.id });

    // Instrumented sandbox registry counting executions
    let paymentExecCount = 0;
    const countedPayTool: SandboxToolDefinition = {
      ...defaultSandboxToolRegistry.get("simulate_payment")!,
      async execute(input, ctx) {
        paymentExecCount += 1;
        return defaultSandboxToolRegistry.get("simulate_payment")!.execute(input, ctx);
      },
    };
    const registry = new SandboxToolRegistry([
      countedPayTool,
      defaultSandboxToolRegistry.get("create_support_ticket")!,
    ]);

    const gateway = new ActionGateway(prisma, { registry, approvalTtlMs: 60_000 });
    const approvalService = new ApprovalService(prisma, registry);
    const keyId1 = `ed25519-p4-${runId}-v1`;
    const keyId2 = `ed25519-p4-${runId}-v2`;
    createdKeyIds.push(keyId1, keyId2);
    const auditService = new AuditService(prisma, new InMemoryEd25519KeyProvider(keyId1));

    const baseNow = Date.now();
    const payInput = { amount: 15000, currency: "USD", recipient: "acme-vendor-sandbox" };

    // Scenario A (Req 1-2): Policy requiring approval creates PENDING approval; tool never executes
    const pendingRes = await gateway.executeAction(
      authedAgent1,
      {
        toolSlug: "simulate_payment",
        action: "transfer",
        input: payInput,
        idempotencyKey: `p4-apr-1-${runId}`,
      },
      baseNow
    );
    expect(pendingRes.status).toBe("REQUIRES_APPROVAL");
    expect(pendingRes.executed).toBe(false);
    expect(pendingRes.approvalId).toBeTruthy();
    expect(paymentExecCount).toBe(0);

    const approvalId = pendingRes.approvalId!;

    // Req 5-6: Unauthorized VIEWER cannot approve or reject
    await expect(approvalService.approveRequest(viewerA, approvalId, {}, baseNow)).rejects.toThrow(
      /does not have permission/
    );
    await expect(
      approvalService.rejectRequest(viewerA, approvalId, { reason: "Nope" }, baseNow)
    ).rejects.toThrow(/does not have permission/);

    // Scenario G (Req 8): Cross-tenant Org B cannot inspect, approve, or reject
    await expect(approvalService.getApproval(ownerB, approvalId, baseNow)).rejects.toThrow(
      /Approval request not found/
    );
    await expect(approvalService.approveRequest(ownerB, approvalId, {}, baseNow)).rejects.toThrow(
      /Approval request not found/
    );

    // Req 12-13: Concurrent approval submissions produce exactly one winner
    const [r1, r2] = await Promise.allSettled([
      approvalService.approveRequest(approverA, approvalId, { note: "Approved by A" }, baseNow + 100),
      approvalService.approveRequest(ownerA, approvalId, { note: "Approved by Owner" }, baseNow + 100),
    ]);
    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    // Approval alone MUST NOT execute the tool (Req 20-21)
    expect(paymentExecCount).toBe(0);

    // Scenario C (Req 14-16): Modified payload, different agent, different tool CANNOT reuse approval
    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: { ...payInput, amount: 999999 }, // tampered payload!
          idempotencyKey: `p4-tamper-${runId}`,
          approvalId,
        },
        baseNow + 200
      )
    ).rejects.toThrow(/canonical payload hash/i);

    await expect(
      gateway.executeAction(
        authedAgent2, // different agent!
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: payInput,
          idempotencyKey: `p4-wrong-agent-${runId}`,
          approvalId,
        },
        baseNow + 200
      )
    ).rejects.toThrow(/different agent/i);

    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "create_support_ticket", // different tool!
          action: "create",
          input: { customerId: "cust-1001", subject: "Bypass", priority: "LOW" },
          idempotencyKey: `p4-wrong-tool-${runId}`,
          approvalId,
        },
        baseNow + 200
      )
    ).rejects.toThrow(/different tool/i);

    // Scenario B (Req 21, 23): Exact approved action executes ONCE through ActionGateway
    const execRes = await gateway.executeAction(
      authedAgent1,
      {
        toolSlug: "simulate_payment",
        action: "transfer",
        input: payInput,
        idempotencyKey: `p4-exec-1-${runId}`,
        approvalId,
      },
      baseNow + 300
    );
    expect(execRes.status).toBe("EXECUTED");
    expect(execRes.executed).toBe(true);
    expect(execRes.approvalId).toBe(approvalId);
    expect(paymentExecCount).toBe(1);

    // Replay of consumed approval is rejected (Req 23)
    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: payInput,
          idempotencyKey: `p4-replay-${runId}`,
          approvalId,
        },
        baseNow + 400
      )
    ).rejects.toThrow(/already been consumed/i);
    expect(paymentExecCount).toBe(1);

    // Scenario D (Req 11): Rejected action cannot execute
    const rejReq = await gateway.executeAction(
      authedAgent1,
      {
        toolSlug: "simulate_payment",
        action: "transfer",
        input: { ...payInput, amount: 22000 },
        idempotencyKey: `p4-rej-${runId}`,
      },
      baseNow + 500
    );
    await approvalService.rejectRequest(
      approverA,
      rejReq.approvalId!,
      { reason: "Exceeds budget" },
      baseNow + 600
    );
    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: { ...payInput, amount: 22000 },
          idempotencyKey: `p4-rej-exec-${runId}`,
          approvalId: rejReq.approvalId!,
        },
        baseNow + 700
      )
    ).rejects.toThrow(/cannot authorize execution/i);

    // Req 10: Cancelled approval cannot be approved
    const cancelReq = await gateway.executeAction(
      authedAgent1,
      {
        toolSlug: "simulate_payment",
        action: "transfer",
        input: { ...payInput, amount: 3000 },
        idempotencyKey: `p4-cancel-${runId}`,
      },
      baseNow + 800
    );
    await approvalService.cancelRequest(ownerA, cancelReq.approvalId!, {}, baseNow + 900);
    await expect(
      approvalService.approveRequest(approverA, cancelReq.approvalId!, {}, baseNow + 950)
    ).rejects.toThrow(/terminal state/i);

    // Scenario E (Req 9, 24): Expiry enforced on both approval and execution without background job
    const expReq = await gateway.executeAction(
      authedAgent1,
      {
        toolSlug: "simulate_payment",
        action: "transfer",
        input: { ...payInput, amount: 4000 },
        idempotencyKey: `p4-exp-${runId}`,
      },
      baseNow
    );
    await approvalService.approveRequest(approverA, expReq.approvalId!, {}, baseNow + 1000);
    // Attempt execution AFTER expiry (baseNow + 120_000 > baseNow + 60_000)
    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: { ...payInput, amount: 4000 },
          idempotencyKey: `p4-exp-exec-${runId}`,
          approvalId: expReq.approvalId!,
        },
        baseNow + 120_000
      )
    ).rejects.toThrow(/expired/i);

    // Req 18-19 & 17: Deactivated tool & changed policy block execution of approved action
    const deactivatedToolReq = await gateway.executeAction(
      authedAgent1,
      {
        toolSlug: "simulate_payment",
        action: "transfer",
        input: { ...payInput, amount: 5500 },
        idempotencyKey: `p4-tooloff-${runId}`,
      },
      baseNow + 1000
    );
    await approvalService.approveRequest(
      approverA,
      deactivatedToolReq.approvalId!,
      {},
      baseNow + 1100
    );
    await prisma.tool.update({
      where: {
        organizationId_slug: { organizationId: regA.organization.id, slug: "simulate_payment" },
      },
      data: { isEnabled: false },
    });
    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: { ...payInput, amount: 5500 },
          idempotencyKey: `p4-tooloff-exec-${runId}`,
          approvalId: deactivatedToolReq.approvalId!,
        },
        baseNow + 1200
      )
    ).rejects.toThrow(/deactivated/i);
    await prisma.tool.update({
      where: {
        organizationId_slug: { organizationId: regA.organization.id, slug: "simulate_payment" },
      },
      data: { isEnabled: true },
    });

    // Archive policy after approval -> blocked by POLICY_CHANGED_SINCE_APPROVAL
    await policyService.archivePolicy(ownerA, pol.policy.id);
    await expect(
      gateway.executeAction(
        authedAgent1,
        {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: { ...payInput, amount: 5500 },
          idempotencyKey: `p4-polchg-exec-${runId}`,
          approvalId: deactivatedToolReq.approvalId!,
        },
        baseNow + 1300
      )
    ).rejects.toThrow(/Bound policy version is no longer active/i);

    // Scenario F (Req 26-36): Ed25519 checkpoint signing, key rotation, export, and independent verification
    const cp1 = await auditService.createCheckpoint(ownerA);
    expect(cp1.checkpoint.signingKeyId).toBe(keyId1);

    await auditService.rotateSigningKey(ownerA, keyId2);
    const cp2 = await auditService.createCheckpoint(ownerA);
    expect(cp2.checkpoint.signingKeyId).toBe(keyId2);

    const verification = await auditService.verifyOrganizationAudit(ownerA);
    expect(verification.report.valid).toBe(true);
    expect(verification.report.checkedCheckpoints).toBe(2);

    // Exported bundle contains zero private key material and verifies independently
    const exported = await auditService.exportEvidenceBundle(ownerA);
    expect(JSON.stringify(exported)).not.toContain("PRIVATE KEY");
    expect(verifyAuditEvidenceBundle(exported).valid).toBe(true);

    // Cross-tenant Org B cannot inspect Org A's checkpoint
    await expect(auditService.getCheckpoint(ownerB, cp1.checkpoint.id)).rejects.toThrow(
      /Audit checkpoint not found/
    );
  });
});
