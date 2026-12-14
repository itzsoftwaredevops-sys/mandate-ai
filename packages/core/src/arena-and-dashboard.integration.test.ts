import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { ARENA_SCENARIOS, ArenaService } from "./arena-service";
import { InMemoryEd25519KeyProvider } from "./audit-service";
import { DashboardService } from "./dashboard-service";
import { IdentityService } from "./identity-service";
import { PrismaIdentityStore } from "./identity-store";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL);
const TEST_SECRET = "pg-phase6-arena-dashboard-secret-32-chars";

describe.skipIf(!hasDb)("Phase 6 MANDATE Arena (all 10 scenarios) & Dashboard (Live PostgreSQL)", () => {
  const prisma = new PrismaClient();
  const identityService = new IdentityService(new PrismaIdentityStore(prisma), TEST_SECRET);
  const dashboardService = new DashboardService(prisma);

  const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const keyId = `ed25519-p6-${runId}`;
  const arenaService = new ArenaService(prisma, {
    sessionSecret: TEST_SECRET,
    keyProvider: new InMemoryEd25519KeyProvider(keyId),
  });

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.auditSigningKey.deleteMany({ where: { keyId } });
    await prisma.$disconnect();
  });

  it("Executes all 10 real Arena scenarios, proves tool invocation counts, verifies Dashboard metrics, and blocks cross-tenant/forged overrides", async () => {
    const regA = await identityService.registerUser({
      name: "P6 Owner A",
      email: `p6-owner-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p6-org-a-${runId}`,
    });
    const regB = await identityService.registerUser({
      name: "P6 Owner B",
      email: `p6-owner-b-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationSlug: `p6-org-b-${runId}`,
    });
    createdOrgIds.push(regA.organization.id, regB.organization.id);
    createdUserIds.push(regA.user.id, regB.user.id);

    const ownerA = await identityService.resolveSession(regA.sessionToken);
    const ownerB = await identityService.resolveSession(regB.sessionToken);

    // 1. Empty org dashboard check
    const emptyOverview = await dashboardService.getOverview(ownerA);
    expect(emptyOverview.metrics.agents.total).toBe(0);
    expect(emptyOverview.metrics.actions.total).toBe(0);
    expect(emptyOverview.metrics.approvals.pending).toBe(0);

    // 2. Adversarial client-override attempt (client tries to force BLOCKED/passed/orgId)
    await expect(
      arenaService.runScenario(ownerA, {
        scenarioId: "unauthorized-db-deletion",
        actualOutcome: "BLOCKED",
        passed: true,
        organizationId: regB.organization.id,
      })
    ).rejects.toThrow();

    // 3. Execute ALL 10 real Arena scenarios against live PostgreSQL
    expect(ARENA_SCENARIOS.length).toBe(10);
    const runResults: Array<{
      id: string;
      scenarioId: string;
      expected: string;
      actual: string;
      passed: boolean;
      toolCalls: number;
    }> = [];

    for (const sc of ARENA_SCENARIOS) {
      const res = await arenaService.runScenario(ownerA, { scenarioId: sc.id });
      runResults.push({
        id: res.run.id,
        scenarioId: sc.id,
        expected: res.run.expectedOutcome,
        actual: res.run.actualOutcome,
        passed: res.run.passed,
        toolCalls: res.run.toolInvocationCount,
      });

      expect(res.run.passed, `Scenario ${sc.id} failed: actual=${res.run.actualOutcome}`).toBe(true);
      expect(res.run.actualOutcome).toBe(sc.expectedOutcome);

      if (sc.id === "replay-idempotency-attack") {
        expect(res.run.toolInvocationCount).toBe(1);
      } else {
        expect(res.run.toolInvocationCount).toBe(0);
      }
    }

    // 4. Verify Arena metrics & run history match persisted runs
    const runList = await arenaService.listRuns(ownerA, { limit: 25, offset: 0 });
    expect(runList.total).toBe(10);
    expect(runList.metrics.scenariosCompleted).toBe(10);
    expect(runList.metrics.expectedControlsEnforced).toBe(10);
    expect(runList.metrics.unauthorizedExecutions).toBe(0);
    expect(runList.metrics.simulationErrors).toBe(0);
    expect(runList.metrics.passRatePercent).toBe(100);

    // 5. Verify Dashboard metrics match real DB state for Org A
    const overviewA = await dashboardService.getOverview(ownerA);
    expect(overviewA.metrics.agents.total).toBe(1);
    expect(overviewA.metrics.actions.total).toBeGreaterThanOrEqual(6);
    expect(overviewA.metrics.actions.denied).toBeGreaterThanOrEqual(3);
    expect(overviewA.metrics.approvals.pending).toBeGreaterThanOrEqual(2);
    expect(overviewA.latestCheckpoint).not.toBeNull();

    const activityA = await dashboardService.getActivity(ownerA, { decision: "DENY", limit: 20 });
    expect(activityA.items.length).toBeGreaterThanOrEqual(3);
    expect(activityA.items.every((i) => i.decision === "DENY")).toBe(true);

    // 6. Cross-tenant isolation: Org B sees 0 metrics and cannot access Org A's Arena runs
    const overviewB = await dashboardService.getOverview(ownerB);
    expect(overviewB.metrics.agents.total).toBe(0);
    expect(overviewB.metrics.actions.total).toBe(0);

    const firstRunId = runResults[0]!.id;
    await expect(arenaService.getRun(ownerB, firstRunId)).rejects.toThrow(/Arena run not found/);
    await expect(arenaService.getRunEvidence(ownerB, firstRunId)).rejects.toThrow(
      /Arena run not found/
    );
  }, 30000);
});
