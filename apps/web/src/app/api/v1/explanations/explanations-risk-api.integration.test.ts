import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { MandateClient } from "@mandate/agent-sdk";
import { IdentityService, PolicyService, PrismaIdentityStore } from "@mandate/core";
import { afterAll, describe, expect, it } from "vitest";
import { POST as executeActionRoute } from "../actions/execute/route";
import { GET as listActionsRoute } from "../actions/route";
import { GET as getActionRiskRoute } from "../actions/[actionId]/risk/route";
import { GET as getActionExplanationRoute } from "../actions/[actionId]/explanation/route";
import { POST as postExplanationRoute } from "./route";
import { GET as getRiskSummaryRoute } from "../risk/summary/route";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL && process.env.AUTH_SESSION_SECRET);

describe.skipIf(!hasDb)("Phase 5 SDK + Risk & Advisory Explanation API integration tests", () => {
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

  it("Runs MandateClient (SDK) against real /api/v1/actions routes and verifies risk + advisory explanation endpoints", async () => {
    const reg = await identityService.registerUser({
      name: "P5 Owner",
      email: `p5-owner-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p5-org-${runId}`,
    });
    createdOrgIds.push(reg.organization.id);
    createdUserIds.push(reg.user.id);
    const owner = await identityService.resolveSession(reg.sessionToken);

    const agent = await identityService.createAgent(owner, {
      name: "P5 SDK Agent",
      slug: `p5-sdk-agent-${runId}`,
      roles: ["support"],
      allowedToolSlugs: ["search_documents", "simulate_payment"],
      rateLimitPerMinute: 60,
      dailyQuota: 500,
    });
    const cred = await identityService.issueAgentCredential(owner, agent.id, { label: "sdk-key" });

    const pol = await policyService.createPolicy(owner, {
      name: "P5 SDK Policy",
      slug: `p5-sdk-pol-${runId}`,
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
          },
          {
            id: "approve-pay",
            name: "Approve payment",
            effect: "REQUIRE_APPROVAL",
            priority: 200,
            enabled: true,
            tools: ["simulate_payment"],
            conditions: [],
          },
        ],
      },
    });
    await policyService.publishPolicy(owner, pol.policy.id, { versionId: pol.version.id });
    await policyService.activatePolicy(owner, pol.policy.id, { versionId: pol.version.id });

    // Wire MandateClient directly to the real Next.js Route Handlers
    const sdk = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: cred.rawToken,
      fetchImpl: async (url, init) => {
        const req = new NextRequest(String(url), {
          method: init?.method ?? "GET",
          headers: init?.headers as Record<string, string>,
          body: init?.body ? String(init.body) : undefined,
        });
        if (String(url).endsWith("/api/v1/actions/execute")) {
          return executeActionRoute(req);
        }
        return listActionsRoute(req);
      },
    });

    // Scenario A: Authorized execution via SDK
    const execResult = await sdk.execute({
      tool: "search_documents",
      action: "search",
      input: { query: "policy" },
      idempotencyKey: `p5-sdk-allow-${runId}`,
    });
    expect(execResult.status).toBe("EXECUTED");
    expect(execResult.executed).toBe(true);

    // Scenario C: Human approval via SDK (never reports execution success)
    const approvalResult = await sdk.execute({
      tool: "simulate_payment",
      action: "transfer",
      input: { amount: 9000, currency: "USD", recipient: "sandbox-vendor" },
      idempotencyKey: `p5-sdk-apr-${runId}`,
    });
    expect(approvalResult.status).toBe("REQUIRES_APPROVAL");
    expect(approvalResult.executed).toBe(false);
    expect(approvalResult.approvalId).toBeTruthy();

    // Scenario G: Recover action by idempotency key without duplicate execution
    const recovered = await sdk.findActionByIdempotencyKey(`p5-sdk-allow-${runId}`);
    expect(recovered?.id).toBe(execResult.actionRequestId);

    // Risk & Summary endpoints
    const riskRes = await getActionRiskRoute(
      new NextRequest(`http://localhost:3000/api/v1/actions/${approvalResult.actionRequestId}/risk`, {
        method: "GET",
        headers: { authorization: `Bearer ${reg.sessionToken}` },
      }),
      { params: Promise.resolve({ actionId: approvalResult.actionRequestId }) }
    );
    expect(riskRes.status).toBe(200);
    const riskBody = (await riskRes.json()) as {
      risk: { score: number; authoritativeForAuthorization: boolean };
    };
    expect(riskBody.risk.score).toBeGreaterThan(0);
    expect(riskBody.risk.authoritativeForAuthorization).toBe(false);

    const summaryRes = await getRiskSummaryRoute(
      new NextRequest("http://localhost:3000/api/v1/risk/summary", {
        method: "GET",
        headers: { authorization: `Bearer ${reg.sessionToken}` },
      })
    );
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as { totalAssessments: number };
    expect(summaryBody.totalAssessments).toBeGreaterThanOrEqual(2);

    // Scenario E: Explanation endpoint degrades gracefully when GEMINI_API_KEY is absent (or opt-out)
    const explRes = await postExplanationRoute(
      new NextRequest("http://localhost:3000/api/v1/explanations", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${reg.sessionToken}`,
        },
        body: JSON.stringify({
          targetType: "ACTION",
          targetId: approvalResult.actionRequestId,
          optInAiExplanation: false,
        }),
      })
    );
    expect(explRes.status).toBe(200);
    const explBody = (await explRes.json()) as {
      advisory: { status: string; advisoryOnly: boolean; authoritative: boolean };
    };
    expect(explBody.advisory.advisoryOnly).toBe(true);
    expect(explBody.advisory.authoritative).toBe(false);
    expect(explBody.advisory.status).toBe("UNAVAILABLE");

    const getExplRes = await getActionExplanationRoute(
      new NextRequest(
        `http://localhost:3000/api/v1/actions/${execResult.actionRequestId}/explanation?optIn=false`,
        {
          method: "GET",
          headers: { authorization: `Bearer ${reg.sessionToken}` },
        }
      ),
      { params: Promise.resolve({ actionId: execResult.actionRequestId }) }
    );
    expect(getExplRes.status).toBe(200);
  });
});
