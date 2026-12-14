import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { ActionGateway } from "./action-gateway";
import { IdentityService } from "./identity-service";
import { PrismaIdentityStore, type IdentityStore } from "./identity-store";
import { PolicyService } from "./policy-service";
import { InMemoryRateLimitStore } from "./rate-limit";
import { hashSessionToken } from "./session";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

const hasDb = Boolean(process.env.DATABASE_URL);
const TEST_SECRET = "pg-phase7-2-security-remediation-secret-32c";

describe.skipIf(!hasDb)("Phase 7.2 Security Remediation Suite (F-11, F-01 isEnabled, F-13)", () => {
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

  it("F-11: persists hashed sessions, revokes on logout, keeps concurrent sessions independent, and fails closed on DB errors", async () => {
    const reg = await identityService.registerUser({
      name: "Session Owner",
      email: `p72-session-${runId}@mandate.test`,
      password: "SessionPassword!2026",
      organizationSlug: `p72-sess-${runId}`,
    });
    createdOrgIds.push(reg.organization.id);
    createdUserIds.push(reg.user.id);

    // Raw session token is NOT stored in DB; only SHA-256 tokenHash is stored
    const dbSession1 = await prisma.userSession.findUnique({
      where: { tokenHash: hashSessionToken(reg.sessionToken) },
    });
    expect(dbSession1).not.toBeNull();
    expect(dbSession1?.tokenHash).not.toBe(reg.sessionToken);
    expect(dbSession1?.revokedAt).toBeNull();

    // Valid session accesses protected identity resolution
    const human1 = await identityService.resolveSession(reg.sessionToken);
    expect(human1.userId).toBe(reg.user.id);

    // Concurrent second login creates an independent session
    const login2 = await identityService.loginUser({
      email: reg.user.email,
      password: "SessionPassword!2026",
      organizationId: reg.organization.id,
    });
    expect(login2.sessionToken).not.toBe(reg.sessionToken);

    // Logout revokes session 1 server-side
    const logoutRes = await identityService.logoutSession(reg.sessionToken);
    expect(logoutRes.revoked).toBe(true);

    // Reusing revoked session 1 MUST fail closed
    await expect(identityService.resolveSession(reg.sessionToken)).rejects.toThrow(/revoked/i);

    // Second logout on already-revoked token returns revoked=false cleanly
    expect((await identityService.logoutSession(reg.sessionToken)).revoked).toBe(false);

    // Concurrent session 2 remains valid after session 1 logs out
    const human2 = await identityService.resolveSession(login2.sessionToken);
    expect(human2.userId).toBe(reg.user.id);

    // Legacy v1 stateless token is rejected
    await expect(identityService.resolveSession("v1.eyJzdWIiOiJ4In0.fakesig")).rejects.toThrow(
      /Legacy session token invalidated/
    );

    // Expired session rejected even if revokedAt is null
    await expect(
      identityService.resolveSession(login2.sessionToken, Date.now() + 13 * 60 * 60 * 1000)
    ).rejects.toThrow(/Session expired/);

    // Database unavailability fails closed (never authorizes)
    const failingStore = {
      findSessionByTokenHash: async () => {
        throw new Error("DB_CONNECTION_LOST");
      },
    } as unknown as IdentityStore;
    const failingIdentity = new IdentityService(failingStore, TEST_SECRET);
    await expect(failingIdentity.resolveSession(login2.sessionToken)).rejects.toThrow(
      /DB_CONNECTION_LOST/
    );
  });

  it("F-01: ActionGateway rejects disabled database tool (dbTool.isEnabled=false) with 409 TOOL_DEACTIVATED", async () => {
    const reg = await identityService.registerUser({
      name: "Tool Disable Owner",
      email: `p72-tool-${runId}@mandate.test`,
      password: "ToolPassword!2026",
      organizationSlug: `p72-tool-${runId}`,
    });
    createdOrgIds.push(reg.organization.id);
    createdUserIds.push(reg.user.id);
    const owner = await identityService.resolveSession(reg.sessionToken);

    const agent = await identityService.createAgent(owner, {
      name: "Tool Test Agent",
      slug: `p72-agent-${runId}`,
      roles: ["support"],
      allowedToolSlugs: ["search_documents"],
      rateLimitPerMinute: 60,
      dailyQuota: 1000,
    });
    const cred = await identityService.issueAgentCredential(owner, agent.id, { label: "k1" });
    const authedAgent = await identityService.authenticateAgentToken(cred.rawToken);

    const pol = await policyService.createPolicy(owner, {
      name: "Allow Search",
      slug: `p72-allow-${runId}`,
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "allow-search",
            name: "Allow search",
            effect: "ALLOW",
            priority: 100,
            enabled: true,
            tools: ["search_documents"],
            conditions: [],
          },
        ],
      },
    });
    await policyService.publishPolicy(owner, pol.policy.id, { versionId: pol.version.id });
    await policyService.activatePolicy(owner, pol.policy.id, { versionId: pol.version.id });

    // Create disabled DB tool row for this organization
    await prisma.tool.create({
      data: {
        organizationId: reg.organization.id,
        slug: "search_documents",
        name: "Search Documents",
        category: "INTERNAL_API",
        isEnabled: false,
      },
    });

    const gateway = new ActionGateway(prisma);
    await expect(
      gateway.executeAction(authedAgent, {
        toolSlug: "search_documents",
        action: "search",
        input: { query: "policy" },
        idempotencyKey: `p72-disabled-tool-${runId}`,
      })
    ).rejects.toThrow(/deactivated/i);
  });

  it("F-13: InMemoryRateLimitStore enforces bounded windows and resets cleanly", async () => {
    const store = new InMemoryRateLimitStore(2);
    const t0 = 1_700_000_000_000;
    expect((await store.consume("k1", 2, 60_000, t0)).allowed).toBe(true);
    expect((await store.consume("k1", 2, 60_000, t0 + 100)).allowed).toBe(true);
    const blocked = await store.consume("k1", 2, 60_000, t0 + 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    await store.reset("k1");
    expect((await store.consume("k1", 2, 60_000, t0 + 300)).allowed).toBe(true);
  });
});
