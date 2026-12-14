import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { ActionGateway, IdentityService, PolicyService, PrismaIdentityStore } from "@mandate/core";
import { afterAll, describe, expect, it } from "vitest";
import { GET as listApprovalsRoute } from "./route";
import { POST as approveRoute } from "./[approvalId]/approve/route";
import { POST as createCheckpointRoute } from "../audit/checkpoints/route";
import { POST as verifyAuditRoute } from "../audit/verify/route";
import { GET as exportAuditRoute } from "../audit/export/route";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL && process.env.AUTH_SESSION_SECRET);

describe.skipIf(!hasDb)("Phase 4 /api/v1/approvals & /api/v1/audit HTTP route integration tests", () => {
  const prisma = new PrismaClient();
  const identityService = new IdentityService(
    new PrismaIdentityStore(prisma),
    process.env.AUTH_SESSION_SECRET ?? "fallback-secret-for-skipped-suite-only"
  );
  const policyService = new PolicyService(prisma);
  const gateway = new ActionGateway(prisma);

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

  it("Enforces auth, RBAC, approval workflow, checkpoint signing, and verification via real route handlers", async () => {
    // 1. Unauthenticated -> 401
    const unauth = await listApprovalsRoute(
      new NextRequest("http://localhost:3000/api/v1/approvals", { method: "GET" })
    );
    expect(unauth.status).toBe(401);

    // 2. Setup org, owner, viewer, active policy, agent, and pending approval
    const reg = await identityService.registerUser({
      name: "P4 HTTP Owner",
      email: `p4-http-owner-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p4-http-${runId}`,
    });
    const regViewer = await identityService.registerUser({
      name: "P4 HTTP Viewer",
      email: `p4-http-viewer-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p4-http-v-${runId}`,
    });
    createdOrgIds.push(reg.organization.id, regViewer.organization.id);
    createdUserIds.push(reg.user.id, regViewer.user.id);

    const owner = await identityService.resolveSession(reg.sessionToken);
    await identityService.addMember(owner, reg.organization.id, {
      email: regViewer.user.email,
      role: "VIEWER",
    });
    const viewerLogin = await identityService.loginUser({
      email: regViewer.user.email,
      password: "PgTestPassword!2026",
      organizationId: reg.organization.id,
    });

    const agent = await identityService.createAgent(owner, {
      name: "P4 HTTP Agent",
      slug: `p4-http-agt-${runId}`,
      roles: ["finance"],
      allowedToolSlugs: ["simulate_payment"],
      rateLimitPerMinute: 60,
      dailyQuota: 500,
    });
    const cred = await identityService.issueAgentCredential(owner, agent.id, { label: "key-1" });
    const authedAgent = await identityService.authenticateAgentToken(cred.rawToken);

    const pol = await policyService.createPolicy(owner, {
      name: "P4 HTTP Policy",
      slug: `p4-http-pol-${runId}`,
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "approve-pay",
            name: "Approve payment",
            effect: "REQUIRE_APPROVAL",
            priority: 100,
            enabled: true,
            tools: ["simulate_payment"],
            conditions: [],
          },
        ],
      },
    });
    await policyService.publishPolicy(owner, pol.policy.id, { versionId: pol.version.id });
    await policyService.activatePolicy(owner, pol.policy.id, { versionId: pol.version.id });

    const pending = await gateway.executeAction(authedAgent, {
      toolSlug: "simulate_payment",
      action: "transfer",
      input: { amount: 7500, currency: "USD", recipient: "sandbox-co" },
      idempotencyKey: `p4-http-idem-${runId}`,
    });
    expect(pending.approvalId).toBeTruthy();

    // 3. VIEWER cannot approve -> 403
    const viewerApproveRes = await approveRoute(
      new NextRequest(`http://localhost:3000/api/v1/approvals/${pending.approvalId}/approve`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${viewerLogin.sessionToken}`,
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ approvalId: pending.approvalId! }) }
    );
    expect(viewerApproveRes.status).toBe(403);

    // 4. OWNER approves -> 200
    const ownerApproveRes = await approveRoute(
      new NextRequest(`http://localhost:3000/api/v1/approvals/${pending.approvalId}/approve`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${reg.sessionToken}`,
        },
        body: JSON.stringify({ note: "Verified invoice" }),
      }),
      { params: Promise.resolve({ approvalId: pending.approvalId! }) }
    );
    expect(ownerApproveRes.status).toBe(200);

    // 5. Sign Ed25519 checkpoint -> 201, Verify -> 200 valid, Export -> 200 without private keys
    const cpRes = await createCheckpointRoute(
      new NextRequest("http://localhost:3000/api/v1/audit/checkpoints", {
        method: "POST",
        headers: { authorization: `Bearer ${reg.sessionToken}` },
      })
    );
    expect(cpRes.status).toBe(201);

    const verifyRes = await verifyAuditRoute(
      new NextRequest("http://localhost:3000/api/v1/audit/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${reg.sessionToken}`,
        },
        body: JSON.stringify({}),
      })
    );
    expect(verifyRes.status).toBe(200);
    const verifyBody = (await verifyRes.json()) as { report: { valid: boolean } };
    expect(verifyBody.report.valid).toBe(true);

    const exportRes = await exportAuditRoute(
      new NextRequest("http://localhost:3000/api/v1/audit/export", {
        method: "GET",
        headers: { authorization: `Bearer ${reg.sessionToken}` },
      })
    );
    expect(exportRes.status).toBe(200);
    const exportText = await exportRes.text();
    expect(exportText).not.toContain("PRIVATE KEY");
  });
});
