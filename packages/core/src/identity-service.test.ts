import { describe, expect, it } from "vitest";
import { IdentityService } from "./identity-service";
import { InMemoryIdentityStore } from "./identity-store";

const TEST_SESSION_SECRET = "test-session-secret-key-at-least-32-chars";

function createTestHarness() {
  const store = new InMemoryIdentityStore();
  const service = new IdentityService(store, TEST_SESSION_SECRET);
  return { store, service };
}

describe("IdentityService — Phase 1 security, tenancy, RBAC, and agent credentials", () => {
  it("registers, logs in, resolves session, and rejects invalid credentials", async () => {
    const { service } = createTestHarness();

    const reg = await service.registerUser({
      name: "Ada Vance",
      email: "ada@acme.dev",
      password: "StrongPassword!2026",
      organizationName: "Acme Corp",
      organizationSlug: "acme-corp",
    });

    expect(reg.role).toBe("OWNER");
    expect(reg.organization.slug).toBe("acme-corp");

    const session = await service.resolveSession(reg.sessionToken);
    expect(session.email).toBe("ada@acme.dev");
    expect(session.organizationId).toBe(reg.organization.id);
    expect(session.role).toBe("OWNER");

    const login = await service.loginUser({
      email: "ada@acme.dev",
      password: "StrongPassword!2026",
    });
    expect(login.user.id).toBe(reg.user.id);

    await expect(
      service.loginUser({ email: "ada@acme.dev", password: "WrongPassword!2026" })
    ).rejects.toThrow(/Invalid email or password/);

    await expect(
      service.loginUser({ email: "nobody@acme.dev", password: "StrongPassword!2026" })
    ).rejects.toThrow(/Invalid email or password/);
  });

  it("enforces RBAC, blocks role escalation, and protects the last OWNER", async () => {
    const { service } = createTestHarness();

    const ownerReg = await service.registerUser({
      name: "Owner One",
      email: "owner@acme.dev",
      password: "StrongPassword!2026",
      organizationSlug: "acme-rbac",
    });
    const adminReg = await service.registerUser({
      name: "Admin User",
      email: "admin@acme.dev",
      password: "StrongPassword!2026",
      organizationSlug: "admin-personal",
    });
    const viewerReg = await service.registerUser({
      name: "Viewer User",
      email: "viewer@acme.dev",
      password: "StrongPassword!2026",
      organizationSlug: "viewer-personal",
    });

    const ownerActor = await service.resolveSession(ownerReg.sessionToken);

    const adminMembership = await service.addMember(ownerActor, ownerReg.organization.id, {
      email: adminReg.user.email,
      role: "ADMIN",
    });
    const viewerMembership = await service.addMember(ownerActor, ownerReg.organization.id, {
      email: viewerReg.user.email,
      role: "VIEWER",
    });

    // Login as ADMIN scoped to acme-rbac
    const adminLogin = await service.loginUser({
      email: adminReg.user.email,
      password: "StrongPassword!2026",
      organizationId: ownerReg.organization.id,
    });
    const adminActor = await service.resolveSession(adminLogin.sessionToken);

    // ADMIN cannot promote VIEWER to OWNER
    await expect(
      service.updateMemberRole(adminActor, ownerReg.organization.id, viewerMembership.id, {
        role: "OWNER",
      })
    ).rejects.toThrow(/Role escalation denied/);

    // ADMIN can promote VIEWER to APPROVER
    const promoted = await service.updateMemberRole(
      adminActor,
      ownerReg.organization.id,
      viewerMembership.id,
      { role: "APPROVER" }
    );
    expect(promoted.role).toBe("APPROVER");

    // VIEWER/APPROVER cannot register agents
    const approverLogin = await service.loginUser({
      email: viewerReg.user.email,
      password: "StrongPassword!2026",
      organizationId: ownerReg.organization.id,
    });
    const approverActor = await service.resolveSession(approverLogin.sessionToken);
    await expect(
      service.createAgent(approverActor, {
        name: "Unauthorized Agent",
        slug: "unauth-agent",
        roles: [],
        allowedToolSlugs: [],
        rateLimitPerMinute: 10,
        dailyQuota: 100,
      })
    ).rejects.toThrow(/does not have permission/);

    // Last OWNER cannot demote themselves
    const members = await service.listMembers(ownerActor, ownerReg.organization.id);
    const ownerMembership = members.find((m) => m.userId === ownerReg.user.id);
    expect(ownerMembership).toBeDefined();
    await expect(
      service.updateMemberRole(ownerActor, ownerReg.organization.id, ownerMembership!.id, {
        role: "ADMIN",
      })
    ).rejects.toThrow(/Cannot demote the last OWNER/);

    // Silence unused var lint
    expect(adminMembership.role).toBe("ADMIN");
  });

  it("strictly enforces tenant isolation across organizations", async () => {
    const { service } = createTestHarness();

    const orgA = await service.registerUser({
      name: "Alice OrgA",
      email: "alice@orga.dev",
      password: "StrongPassword!2026",
      organizationSlug: "org-a",
    });
    const orgB = await service.registerUser({
      name: "Bob OrgB",
      email: "bob@orgb.dev",
      password: "StrongPassword!2026",
      organizationSlug: "org-b",
    });

    const actorA = await service.resolveSession(orgA.sessionToken);
    const actorB = await service.resolveSession(orgB.sessionToken);

    const agentA = await service.createAgent(actorA, {
      name: "OrgA Finance Agent",
      slug: "finance-agent",
      roles: ["finance"],
      allowedToolSlugs: ["payments.transfer"],
      rateLimitPerMinute: 20,
      dailyQuota: 200,
    });

    const issuedA = await service.issueAgentCredential(actorA, agentA.id, {
      label: "Primary key",
    });

    // OrgB cannot read OrgA's members, agents, or credentials
    await expect(service.listMembers(actorB, orgA.organization.id)).rejects.toThrow(
      /Cross-tenant access denied/
    );
    await expect(service.getAgent(actorB, agentA.id)).rejects.toThrow(/Agent not found/);
    await expect(
      service.updateAgent(actorB, agentA.id, { status: "REVOKED" })
    ).rejects.toThrow(/Agent not found/);
    await expect(service.listAgentCredentials(actorB, agentA.id)).rejects.toThrow(
      /Agent not found/
    );
    await expect(
      service.revokeAgentCredential(actorB, agentA.id, issuedA.credential.id)
    ).rejects.toThrow(/Agent credential not found/);
    await expect(
      service.rotateAgentCredential(actorB, agentA.id, issuedA.credential.id, {})
    ).rejects.toThrow(/Agent not found/);
  });

  it("validates, rotates, revokes, expires, and rejects invalid agent credentials", async () => {
    const { service, store } = createTestHarness();

    const owner = await service.registerUser({
      name: "Security Owner",
      email: "sec@mandate.dev",
      password: "StrongPassword!2026",
      organizationSlug: "mandate-sec",
    });
    const actor = await service.resolveSession(owner.sessionToken);

    const agent = await service.createAgent(actor, {
      name: "Payments Worker",
      slug: "payments-worker",
      roles: ["finance"],
      allowedToolSlugs: ["payments.transfer"],
      rateLimitPerMinute: 30,
      dailyQuota: 1000,
    });

    const baseNow = 1_750_000_000_000;
    const issued = await service.issueAgentCredential(
      actor,
      agent.id,
      { label: "v1 key", expiresInDays: 7 },
      baseNow
    );

    // Stored hash must never contain plaintext token
    const storedCred = await store.findAgentCredentialById(
      owner.organization.id,
      agent.id,
      issued.credential.id
    );
    expect(storedCred).not.toBeNull();
    expect(storedCred!.secretHash).not.toContain(issued.rawToken);
    expect(storedCred!.secretHash.startsWith("scrypt$")).toBe(true);

    // Valid token authenticates
    const authed = await service.authenticateAgentToken(issued.rawToken, baseNow + 1000);
    expect(authed.agentId).toBe(agent.id);
    expect(authed.organizationId).toBe(owner.organization.id);

    // Invalid / tampered / malformed tokens are rejected
    await expect(service.authenticateAgentToken("invalid_token", baseNow + 1000)).rejects.toThrow(
      /Invalid agent credential/
    );
    await expect(
      service.authenticateAgentToken(`${issued.rawToken}0`, baseNow + 1000)
    ).rejects.toThrow(/Invalid agent credential/);

    // Expired token is rejected
    await expect(
      service.authenticateAgentToken(issued.rawToken, baseNow + 8 * 24 * 60 * 60 * 1000)
    ).rejects.toThrow(/expired/i);

    // Rotation revokes old token and activates new token
    const rotated = await service.rotateAgentCredential(
      actor,
      agent.id,
      issued.credential.id,
      { label: "v2 key", expiresInDays: 30 },
      baseNow + 2000
    );
    expect(rotated.revokedCredential.revokedAt).not.toBeNull();

    await expect(
      service.authenticateAgentToken(issued.rawToken, baseNow + 3000)
    ).rejects.toThrow(/revoked/i);

    const authedNew = await service.authenticateAgentToken(rotated.rawToken, baseNow + 3000);
    expect(authedNew.credentialId).toBe(rotated.newCredential.id);

    // Suspending the agent immediately blocks authentication even with a valid credential
    await service.updateAgent(actor, agent.id, { status: "SUSPENDED" });
    await expect(
      service.authenticateAgentToken(rotated.rawToken, baseNow + 4000)
    ).rejects.toThrow(/Agent is not active/);

    // Re-activating allows authentication again; explicit revocation blocks permanently
    await service.updateAgent(actor, agent.id, { status: "ACTIVE" });
    await expect(
      service.authenticateAgentToken(rotated.rawToken, baseNow + 5000)
    ).resolves.toMatchObject({ agentId: agent.id });

    await service.revokeAgentCredential(actor, agent.id, rotated.newCredential.id, baseNow + 6000);
    await expect(
      service.authenticateAgentToken(rotated.rawToken, baseNow + 7000)
    ).rejects.toThrow(/revoked/i);

    // Revoked agent cannot be issued new credentials
    await service.updateAgent(actor, agent.id, { status: "REVOKED" });
    await expect(
      service.issueAgentCredential(actor, agent.id, { label: "should fail" })
    ).rejects.toThrow(/revoked agent/i);
  });
});
