import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { verifyAuditChain } from "@mandate/audit-engine";
import { afterAll, describe, expect, it } from "vitest";
import { IdentityService } from "./identity-service";
import { PrismaIdentityStore } from "./identity-store";
import { PolicyService } from "./policy-service";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL);
const TEST_SECRET = "pg-phase2-policy-integration-secret-32-chars";

describe.skipIf(!hasDb)("PolicyService + PostgreSQL live integration tests (Phase 2)", () => {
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

  it("Covers Cases 16-20: policy lifecycle, immutability, concurrency, RBAC, tenant isolation, and persisted evaluation/audit evidence", async () => {
    // Bootstrap Org A (OWNER + VIEWER) and Org B (OWNER)
    const regA = await identityService.registerUser({
      name: "Policy Owner A",
      email: `pol-owner-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Policy Org A ${runId}`,
      organizationSlug: `pg-pol-a-${runId}`,
    });
    createdOrgIds.push(regA.organization.id);
    createdUserIds.push(regA.user.id);

    const regViewer = await identityService.registerUser({
      name: "Policy Viewer A",
      email: `pol-viewer-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Viewer Personal ${runId}`,
      organizationSlug: `pg-pol-v-${runId}`,
    });
    createdOrgIds.push(regViewer.organization.id);
    createdUserIds.push(regViewer.user.id);

    const regB = await identityService.registerUser({
      name: "Policy Owner B",
      email: `pol-owner-b-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Policy Org B ${runId}`,
      organizationSlug: `pg-pol-b-${runId}`,
    });
    createdOrgIds.push(regB.organization.id);
    createdUserIds.push(regB.user.id);

    const ownerA = await identityService.resolveSession(regA.sessionToken);
    const ownerB = await identityService.resolveSession(regB.sessionToken);

    await identityService.addMember(ownerA, regA.organization.id, {
      email: regViewer.user.email,
      role: "VIEWER",
    });
    const viewerLogin = await identityService.loginUser({
      email: regViewer.user.email,
      password: "PgTestPassword!2026",
      organizationId: regA.organization.id,
    });
    const viewerA = await identityService.resolveSession(viewerLogin.sessionToken);

    const agentA = await identityService.createAgent(ownerA, {
      name: "PG Finance Agent",
      slug: `pg-pol-agent-${runId}`,
      roles: ["finance"],
      allowedToolSlugs: ["payments.transfer", "finance.get_invoice_status"],
      rateLimitPerMinute: 30,
      dailyQuota: 1000,
    });

    // 1. Create DRAFT policy in Org A
    const created = await policyService.createPolicy(ownerA, {
      name: "Finance Guardrails",
      slug: `finance-guardrails-${runId}`,
      description: "Live PG test policy",
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "allow-read",
            name: "Allow invoice read",
            effect: "ALLOW",
            priority: 100,
            enabled: true,
            tools: ["finance.get_invoice_status"],
            conditions: [],
            explanation: "Allowed read",
          },
          {
            id: "approve-high-payment",
            name: "Require approval above $1000",
            effect: "REQUIRE_APPROVAL",
            priority: 200,
            enabled: true,
            tools: ["payments.transfer"],
            conditions: [{ field: "params.amount", operator: "greater_than", value: 1000 }],
            explanation: "Approval needed",
          },
        ],
      },
    });
    expect(created.policy.status).toBe("DRAFT");
    expect(created.version.status).toBe("DRAFT");

    // Unpublished DRAFT policy cannot authorize actions -> DENY by default
    const prePublishEval = await policyService.evaluatePolicy(
      { kind: "human", human: ownerA },
      {
        agentId: agentA.id,
        toolSlug: "finance.get_invoice_status",
        parameters: { invoiceId: "INV-1" },
      }
    );
    expect(prePublishEval.evaluation.decision).toBe("DENY");
    expect(prePublishEval.evaluation.defaultDenied).toBe(true);

    // Case 17: Unauthorized activation by VIEWER is rejected
    await expect(policyService.publishPolicy(viewerA, created.policy.id)).rejects.toThrow(
      /does not have permission/
    );
    await expect(policyService.activatePolicy(viewerA, created.policy.id)).rejects.toThrow(
      /does not have permission/
    );

    // Cannot activate an unpublished DRAFT version
    await expect(
      policyService.activatePolicy(ownerA, created.policy.id, { versionId: created.version.id })
    ).rejects.toThrow(/Only PUBLISHED policy versions can be activated/);

    // Publish v1 -> becomes immutable
    const publishedV1 = await policyService.publishPolicy(ownerA, created.policy.id, {
      versionId: created.version.id,
    });
    expect(publishedV1.status).toBe("PUBLISHED");

    // Case 18: Published policy versions cannot be modified / re-published
    await expect(
      policyService.publishPolicy(ownerA, created.policy.id, { versionId: created.version.id })
    ).rejects.toThrow(/immutable/i);

    // Activate v1
    const activated = await policyService.activatePolicy(ownerA, created.policy.id, {
      versionId: publishedV1.id,
    });
    expect(activated.policy.status).toBe("ACTIVE");
    expect(activated.policy.currentActiveVersionId).toBe(publishedV1.id);

    // Case 19: Concurrent version creation does not create duplicate version numbers
    const [vA, vB, vC] = await Promise.all([
      policyService.createPolicyVersion(ownerA, created.policy.id, {
        document: {
          version: "1.0",
          defaultEffect: "DENY",
          rules: [
            {
              id: "r-v-a",
              name: "Concurrent A",
              effect: "ALLOW",
              tools: ["finance.get_invoice_status"],
              conditions: [],
            },
          ],
        },
      }),
      policyService.createPolicyVersion(ownerA, created.policy.id, {
        document: {
          version: "1.0",
          defaultEffect: "DENY",
          rules: [
            {
              id: "r-v-b",
              name: "Concurrent B",
              effect: "ALLOW",
              tools: ["finance.get_invoice_status"],
              conditions: [],
            },
          ],
        },
      }),
      policyService.createPolicyVersion(ownerA, created.policy.id, {
        document: {
          version: "1.0",
          defaultEffect: "DENY",
          rules: [
            {
              id: "r-v-c",
              name: "Concurrent C",
              effect: "ALLOW",
              tools: ["finance.get_invoice_status"],
              conditions: [],
            },
          ],
        },
      }),
    ]);
    const versionNumbers = [vA.versionNumber, vB.versionNumber, vC.versionNumber].sort(
      (a, b) => a - b
    );
    expect(versionNumbers).toEqual([2, 3, 4]);

    // Case 20: Evaluate active policy & verify persisted evaluation + audit hash chain
    const evalAllow = await policyService.evaluatePolicy(
      { kind: "human", human: ownerA },
      {
        agentId: agentA.id,
        toolSlug: "finance.get_invoice_status",
        parameters: { invoiceId: "INV-2026" },
      }
    );
    expect(evalAllow.evaluation.decision).toBe("ALLOW");
    expect(evalAllow.evaluation.policyId).toBe(created.policy.id);

    const fetchedEval = await policyService.getEvaluation(ownerA, evalAllow.evaluationId);
    expect(fetchedEval.decision).toBe("ALLOW");
    expect(fetchedEval.contextHash).toBe(evalAllow.evaluation.contextHash);

    const evalApproval = await policyService.evaluatePolicy(
      { kind: "human", human: ownerA },
      {
        agentId: agentA.id,
        toolSlug: "payments.transfer",
        parameters: { amount: 25000, currency: "USD" },
      }
    );
    expect(evalApproval.evaluation.decision).toBe("REQUIRE_APPROVAL");

    // Case 16: Cross-tenant policy access and cross-tenant evaluation are denied
    await expect(policyService.getPolicy(ownerB, created.policy.id)).rejects.toThrow(
      /Policy not found/
    );
    await expect(policyService.getEvaluation(ownerB, evalAllow.evaluationId)).rejects.toThrow(
      /Evaluation not found/
    );
    await expect(
      policyService.evaluatePolicy(
        { kind: "human", human: ownerB },
        {
          agentId: agentA.id,
          toolSlug: "finance.get_invoice_status",
          parameters: {},
        }
      )
    ).rejects.toThrow(/Agent not found/);

    // Verify tamper-evident audit hash chain for Org A
    const rawAuditEvents = await prisma.auditEvent.findMany({
      where: { organizationId: regA.organization.id },
      orderBy: { sequenceNumber: "asc" },
    });
    expect(rawAuditEvents.length).toBeGreaterThanOrEqual(7);
    const chainCheck = verifyAuditChain(
      rawAuditEvents.map((e) => ({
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
    expect(chainCheck.valid).toBe(true);
    expect(chainCheck.errors).toEqual([]);

    // Archive policy -> can no longer authorize actions
    const archived = await policyService.archivePolicy(ownerA, created.policy.id);
    expect(archived.status).toBe("ARCHIVED");

    const postArchiveEval = await policyService.evaluatePolicy(
      { kind: "human", human: ownerA },
      {
        agentId: agentA.id,
        toolSlug: "finance.get_invoice_status",
        parameters: {},
      }
    );
    expect(postArchiveEval.evaluation.decision).toBe("DENY");
    expect(postArchiveEval.evaluation.defaultDenied).toBe(true);
  });
});
