import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { IdentityService } from "./identity-service";
import { PrismaIdentityStore } from "./identity-store";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL);
const TEST_SECRET = "pg-integration-test-session-secret-32-chars";

describe.skipIf(!hasDb)("PrismaIdentityStore + PostgreSQL live integration tests", () => {
  const prisma = new PrismaClient();
  const service = new IdentityService(new PrismaIdentityStore(prisma), TEST_SECRET);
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

  it("persists auth, enforces cross-tenant isolation, blocks escalation, and atomically rotates credentials in PostgreSQL", async () => {
    // 1. Register two separate tenants
    const regA = await service.registerUser({
      name: "PG Owner A",
      email: `owner-a-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Org A ${runId}`,
      organizationSlug: `pg-org-a-${runId}`,
    });
    createdOrgIds.push(regA.organization.id);
    createdUserIds.push(regA.user.id);

    const regB = await service.registerUser({
      name: "PG Owner B",
      email: `owner-b-${runId}@mandate.test`,
      password: "PgTestPassword!2026",
      organizationName: `PG Org B ${runId}`,
      organizationSlug: `pg-org-b-${runId}`,
    });
    createdOrgIds.push(regB.organization.id);
    createdUserIds.push(regB.user.id);

    const actorA = await service.resolveSession(regA.sessionToken);
    const actorB = await service.resolveSession(regB.sessionToken);

    // 2. Add Org B's user as ADMIN in Org A and verify escalation to OWNER is blocked in DB
    const adminMem = await service.addMember(actorA, regA.organization.id, {
      email: regB.user.email,
      role: "ADMIN",
    });
    const adminLoginInA = await service.loginUser({
      email: regB.user.email,
      password: "PgTestPassword!2026",
      organizationId: regA.organization.id,
    });
    const adminActorInA = await service.resolveSession(adminLoginInA.sessionToken);
    await expect(
      service.updateMemberRole(adminActorInA, regA.organization.id, adminMem.id, {
        role: "OWNER",
      })
    ).rejects.toThrow(/Role escalation denied/);

    // 3. Register agent in Org A and issue credential
    const agentA = await service.createAgent(actorA, {
      name: "PG Finance Agent",
      slug: `pg-finance-${runId}`,
      roles: ["finance"],
      allowedToolSlugs: ["payments.transfer"],
      rateLimitPerMinute: 25,
      dailyQuota: 500,
    });

    const issued = await service.issueAgentCredential(actorA, agentA.id, {
      label: "PG key v1",
      expiresInDays: 14,
    });

    // Verify DB stores salted scrypt hash, never plaintext
    const dbCred = await prisma.agentCredential.findUnique({
      where: { id: issued.credential.id },
    });
    expect(dbCred).not.toBeNull();
    expect(dbCred!.secretHash.startsWith("scrypt$")).toBe(true);
    expect(dbCred!.secretHash).not.toContain(issued.rawToken);

    // 4. Cross-tenant isolation against Org A agent & credential from Org B session
    await expect(service.getAgent(actorB, agentA.id)).rejects.toThrow(/Agent not found/);
    await expect(
      service.revokeAgentCredential(actorB, agentA.id, issued.credential.id)
    ).rejects.toThrow(/Agent credential not found/);

    // 5. Authenticate agent credential against PostgreSQL
    const authed = await service.authenticateAgentToken(issued.rawToken);
    expect(authed.agentId).toBe(agentA.id);
    expect(authed.organizationId).toBe(regA.organization.id);

    // 6. Atomic credential rotation via Prisma $transaction
    const rotated = await service.rotateAgentCredential(actorA, agentA.id, issued.credential.id, {
      label: "PG key v2",
    });
    expect(rotated.revokedCredential.revokedAt).not.toBeNull();

    await expect(service.authenticateAgentToken(issued.rawToken)).rejects.toThrow(/revoked/i);
    const authedV2 = await service.authenticateAgentToken(rotated.rawToken);
    expect(authedV2.credentialId).toBe(rotated.newCredential.id);

    // 7. Revoke v2 credential and verify immediate rejection
    await service.revokeAgentCredential(actorA, agentA.id, rotated.newCredential.id);
    await expect(service.authenticateAgentToken(rotated.rawToken)).rejects.toThrow(/revoked/i);
  });
});
