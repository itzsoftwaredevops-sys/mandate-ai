import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { IdentityService, PrismaIdentityStore } from "@mandate/core";
import { afterAll, describe, expect, it } from "vitest";
import { GET as listScenariosRoute } from "./scenarios/route";
import { GET as listRunsRoute, POST as createRunRoute } from "./runs/route";
import { GET as getRunRoute } from "./runs/[runId]/route";
import { GET as getRunEvidenceRoute } from "./runs/[runId]/evidence/route";
import { GET as overviewRoute } from "../dashboard/overview/route";
import { GET as activityRoute } from "../dashboard/activity/route";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL && process.env.AUTH_SESSION_SECRET);

describe.skipIf(!hasDb)("Phase 6 /api/v1/arena & /api/v1/dashboard HTTP route integration tests", () => {
  const prisma = new PrismaClient();
  const identityService = new IdentityService(
    new PrismaIdentityStore(prisma),
    process.env.AUTH_SESSION_SECRET ?? "fallback-secret-for-skipped-suite-only"
  );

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

  it("Enforces auth, executes live Arena run, serves evidence & dashboard metrics, and blocks cross-tenant access", async () => {
    // 1. Unauthenticated -> 401
    const unauthDash = await overviewRoute(
      new NextRequest("http://localhost:3000/api/v1/dashboard/overview", { method: "GET" })
    );
    expect(unauthDash.status).toBe(401);

    const unauthRun = await createRunRoute(
      new NextRequest("http://localhost:3000/api/v1/arena/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenarioId: "unauthorized-db-deletion" }),
      })
    );
    expect(unauthRun.status).toBe(401);

    // 2. Setup Org A & Org B
    const regA = await identityService.registerUser({
      name: "P6 HTTP A",
      email: `p6-http-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p6-http-a-${runId}`,
    });
    const regB = await identityService.registerUser({
      name: "P6 HTTP B",
      email: `p6-http-b-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p6-http-b-${runId}`,
    });
    createdOrgIds.push(regA.organization.id, regB.organization.id);
    createdUserIds.push(regA.user.id, regB.user.id);

    // 3. GET /api/v1/arena/scenarios -> 10 scenarios
    const scRes = await listScenariosRoute(
      new NextRequest("http://localhost:3000/api/v1/arena/scenarios", {
        method: "GET",
        headers: { authorization: `Bearer ${regA.sessionToken}` },
      })
    );
    expect(scRes.status).toBe(200);
    const scBody = (await scRes.json()) as { scenarios: unknown[] };
    expect(scBody.scenarios.length).toBe(10);

    // 4. POST /api/v1/arena/runs -> 201 BLOCKED (toolInvocationCount === 0)
    const postRes = await createRunRoute(
      new NextRequest("http://localhost:3000/api/v1/arena/runs", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${regA.sessionToken}`,
        },
        body: JSON.stringify({ scenarioId: "unauthorized-db-deletion" }),
      })
    );
    expect(postRes.status).toBe(201);
    const postBody = (await postRes.json()) as {
      run: { id: string; passed: boolean; actualOutcome: string; toolInvocationCount: number };
    };
    expect(postBody.run.passed).toBe(true);
    expect(postBody.run.actualOutcome).toBe("BLOCKED");
    expect(postBody.run.toolInvocationCount).toBe(0);

    // 5. GET runs + evidence + dashboard overview & activity
    const runsRes = await listRunsRoute(
      new NextRequest("http://localhost:3000/api/v1/arena/runs", {
        method: "GET",
        headers: { authorization: `Bearer ${regA.sessionToken}` },
      })
    );
    expect(runsRes.status).toBe(200);

    const evRes = await getRunEvidenceRoute(
      new NextRequest(`http://localhost:3000/api/v1/arena/runs/${postBody.run.id}/evidence`, {
        method: "GET",
        headers: { authorization: `Bearer ${regA.sessionToken}` },
      }),
      { params: Promise.resolve({ runId: postBody.run.id }) }
    );
    expect(evRes.status).toBe(200);

    const dashRes = await overviewRoute(
      new NextRequest("http://localhost:3000/api/v1/dashboard/overview", {
        method: "GET",
        headers: { authorization: `Bearer ${regA.sessionToken}` },
      })
    );
    expect(dashRes.status).toBe(200);

    const actRes = await activityRoute(
      new NextRequest("http://localhost:3000/api/v1/dashboard/activity?decision=DENY", {
        method: "GET",
        headers: { authorization: `Bearer ${regA.sessionToken}` },
      })
    );
    expect(actRes.status).toBe(200);

    // 6. Cross-tenant Org B cannot read Org A's run -> 404
    const crossRes = await getRunRoute(
      new NextRequest(`http://localhost:3000/api/v1/arena/runs/${postBody.run.id}`, {
        method: "GET",
        headers: { authorization: `Bearer ${regB.sessionToken}` },
      }),
      { params: Promise.resolve({ runId: postBody.run.id }) }
    );
    expect(crossRes.status).toBe(404);
  });
});
