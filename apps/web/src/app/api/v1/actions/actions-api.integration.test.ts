import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { IdentityService, PolicyService, PrismaIdentityStore } from "@mandate/core";
import { afterAll, describe, expect, it } from "vitest";
import { POST as evaluateRoute } from "./evaluate/route";
import { POST as executeRoute } from "./execute/route";
import { GET as listActionsRoute } from "./route";
import { GET as getActionRoute } from "./[actionId]/route";
import { GET as getExecutionRoute } from "./[actionId]/execution/route";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL && process.env.AUTH_SESSION_SECRET);

describe.skipIf(!hasDb)("Phase 3 /api/v1/actions/* real route handler integration tests", () => {
  const prisma = new PrismaClient();
  const identityService = new IdentityService(
    new PrismaIdentityStore(prisma),
    process.env.AUTH_SESSION_SECRET ?? "fallback-secret-for-skipped-suite-only"
  );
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

  it("Exercises actual /api/v1/actions/* HTTP route handlers end-to-end against PostgreSQL", async () => {
    // 1. Unauthenticated execute -> 401
    const unauthReq = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        toolSlug: "search_documents",
        action: "search",
        input: { query: "policy" },
        idempotencyKey: `http-unauth-${runId}`,
      }),
    });
    const unauthRes = await executeRoute(unauthReq);
    expect(unauthRes.status).toBe(401);

    // 2. Setup tenant, active policy, agent & credential
    const reg = await identityService.registerUser({
      name: "HTTP Route Owner",
      email: `http-gw-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `http-gw-${runId}`,
    });
    createdOrgIds.push(reg.organization.id);
    createdUserIds.push(reg.user.id);
    const owner = await identityService.resolveSession(reg.sessionToken);

    const agent = await identityService.createAgent(owner, {
      name: "HTTP Test Agent",
      slug: `http-agent-${runId}`,
      roles: ["support"],
      allowedToolSlugs: ["search_documents", "simulate_payment", "update_customer_status"],
      rateLimitPerMinute: 60,
      dailyQuota: 500,
    });
    const cred = await identityService.issueAgentCredential(owner, agent.id, {
      label: "http-key",
    });

    const pol = await policyService.createPolicy(owner, {
      name: "HTTP Route Policy",
      slug: `http-pol-${runId}`,
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "allow-search",
            name: "Allow doc search",
            effect: "ALLOW",
            priority: 100,
            enabled: true,
            tools: ["search_documents"],
            conditions: [],
            explanation: "Doc search allowed",
          },
          {
            id: "approve-sim-pay",
            name: "Approve payment > 1000",
            effect: "REQUIRE_APPROVAL",
            priority: 200,
            enabled: true,
            tools: ["simulate_payment"],
            conditions: [{ field: "params.amount", operator: "greater_than", value: 1000 }],
            explanation: "Approval required",
          },
        ],
      },
    });
    await policyService.publishPolicy(owner, pol.policy.id, { versionId: pol.version.id });
    await policyService.activatePolicy(owner, pol.policy.id, { versionId: pol.version.id });

    // 3. POST /api/v1/actions/evaluate -> 200 ALLOW (dry-run)
    const evalReq = new NextRequest("http://localhost:3000/api/v1/actions/evaluate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cred.rawToken}`,
      },
      body: JSON.stringify({
        toolSlug: "search_documents",
        action: "search",
        input: { query: "security" },
      }),
    });
    const evalRes = await evaluateRoute(evalReq);
    expect(evalRes.status).toBe(200);
    const evalBody = (await evalRes.json()) as { evaluation: { decision: string } };
    expect(evalBody.evaluation.decision).toBe("ALLOW");

    // 4. POST /api/v1/actions/execute (ALLOW) -> 200 EXECUTED
    const execReq = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cred.rawToken}`,
      },
      body: JSON.stringify({
        toolSlug: "search_documents",
        action: "search",
        input: { query: "security" },
        idempotencyKey: `http-exec-${runId}`,
      }),
    });
    const execRes = await executeRoute(execReq);
    expect(execRes.status).toBe(200);
    const execBody = (await execRes.json()) as {
      actionRequestId: string;
      status: string;
      executed: boolean;
    };
    expect(execBody.status).toBe("EXECUTED");
    expect(execBody.executed).toBe(true);

    // 5. POST /api/v1/actions/execute (REQUIRE_APPROVAL) -> 202 REQUIRES_APPROVAL
    const approveReq = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cred.rawToken}`,
      },
      body: JSON.stringify({
        toolSlug: "simulate_payment",
        action: "transfer",
        input: { amount: 5000, currency: "USD", recipient: "sandbox-vendor" },
        idempotencyKey: `http-approve-${runId}`,
      }),
    });
    const approveRes = await executeRoute(approveReq);
    expect(approveRes.status).toBe(202);

    // 6. POST /api/v1/actions/execute (DENY) -> 403 DENIED
    const denyReq = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cred.rawToken}`,
      },
      body: JSON.stringify({
        toolSlug: "update_customer_status",
        action: "update",
        input: { customerId: "cust-1001", status: "PAUSED" },
        idempotencyKey: `http-deny-${runId}`,
      }),
    });
    const denyRes = await executeRoute(denyReq);
    expect(denyRes.status).toBe(403);

    // 7. GET /api/v1/actions, GET /api/v1/actions/:id, GET /api/v1/actions/:id/execution
    const listReq = new NextRequest("http://localhost:3000/api/v1/actions", {
      method: "GET",
      headers: { authorization: `Bearer ${reg.sessionToken}` },
    });
    const listRes = await listActionsRoute(listReq);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { actions: Array<{ id: string }> };
    expect(listBody.actions.length).toBeGreaterThanOrEqual(3);

    const getReq = new NextRequest(
      `http://localhost:3000/api/v1/actions/${execBody.actionRequestId}`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${reg.sessionToken}` },
      }
    );
    const getRes = await getActionRoute(getReq, {
      params: Promise.resolve({ actionId: execBody.actionRequestId }),
    });
    expect(getRes.status).toBe(200);

    const getExecReq = new NextRequest(
      `http://localhost:3000/api/v1/actions/${execBody.actionRequestId}/execution`,
      {
        method: "GET",
        headers: { authorization: `Bearer ${reg.sessionToken}` },
      }
    );
    const getExecRes = await getExecutionRoute(getExecReq, {
      params: Promise.resolve({ actionId: execBody.actionRequestId }),
    });
    expect(getExecRes.status).toBe(200);
    const getExecBody = (await getExecRes.json()) as { execution: { status: string } };
    expect(getExecBody.execution.status).toBe("SUCCEEDED");
  });
});
