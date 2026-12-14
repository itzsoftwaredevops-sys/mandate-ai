import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { AgentStatus, Role } from "@mandate/shared-types";

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  isActive: boolean;
  createdAt: Date;
}

export interface OrganizationRecord {
  id: string;
  slug: string;
  name: string;
  riskApprovalThreshold: number;
  createdAt: Date;
}

export interface MembershipRecord {
  id: string;
  organizationId: string;
  userId: string;
  role: Role;
  createdAt: Date;
  user?: {
    id: string;
    email: string;
    name: string;
    isActive: boolean;
  };
  organization?: OrganizationRecord;
}

export interface AgentRecord {
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  description: string | null;
  status: AgentStatus;
  roles: string[];
  allowedToolSlugs: string[];
  rateLimitPerMinute: number;
  dailyQuota: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentCredentialRecord {
  id: string;
  organizationId: string;
  agentId: string;
  label: string;
  keyPrefix: string;
  secretHash: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface UserSessionRecord {
  id: string;
  userId: string;
  organizationId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  lastSeenAt: Date | null;
  createdAt: Date;
}

export interface IdentityStore {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createUser(input: { email: string; name: string; passwordHash: string }): Promise<UserRecord>;
  createUserWithOrganization(input: {
    email: string;
    name: string;
    passwordHash: string;
    organizationName: string;
    organizationSlug: string;
  }): Promise<{ user: UserRecord; organization: OrganizationRecord }>;
  createOrganizationWithOwner(input: {
    userId: string;
    name: string;
    slug: string;
  }): Promise<OrganizationRecord>;

  findOrganizationById(id: string): Promise<OrganizationRecord | null>;
  findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null>;
  createOrganization(input: { name: string; slug: string }): Promise<OrganizationRecord>;

  findMembership(organizationId: string, userId: string): Promise<MembershipRecord | null>;
  findMembershipById(organizationId: string, membershipId: string): Promise<MembershipRecord | null>;
  listMembershipsForUser(userId: string): Promise<MembershipRecord[]>;
  listMembershipsForOrg(organizationId: string): Promise<MembershipRecord[]>;
  countOwnersInOrg(organizationId: string): Promise<number>;
  createMembership(input: {
    organizationId: string;
    userId: string;
    role: Role;
  }): Promise<MembershipRecord>;
  updateMembershipRole(
    organizationId: string,
    membershipId: string,
    role: Role
  ): Promise<MembershipRecord | null>;

  listAgents(organizationId: string): Promise<AgentRecord[]>;
  findAgentById(organizationId: string, agentId: string): Promise<AgentRecord | null>;
  findAgentBySlug(organizationId: string, slug: string): Promise<AgentRecord | null>;
  createAgent(input: {
    organizationId: string;
    slug: string;
    name: string;
    description?: string | null;
    roles: string[];
    allowedToolSlugs: string[];
    rateLimitPerMinute: number;
    dailyQuota: number;
  }): Promise<AgentRecord>;
  updateAgent(
    organizationId: string,
    agentId: string,
    patch: Partial<{
      name: string;
      description: string | null;
      status: AgentStatus;
      roles: string[];
      allowedToolSlugs: string[];
      rateLimitPerMinute: number;
      dailyQuota: number;
    }>
  ): Promise<AgentRecord | null>;

  listAgentCredentials(organizationId: string, agentId: string): Promise<AgentCredentialRecord[]>;
  findAgentCredentialById(
    organizationId: string,
    agentId: string,
    credentialId: string
  ): Promise<AgentCredentialRecord | null>;
  findAgentCredentialByPrefix(keyPrefix: string): Promise<AgentCredentialRecord | null>;
  createAgentCredential(input: {
    organizationId: string;
    agentId: string;
    label: string;
    keyPrefix: string;
    secretHash: string;
    expiresAt: Date | null;
  }): Promise<AgentCredentialRecord>;
  revokeAgentCredential(
    organizationId: string,
    agentId: string,
    credentialId: string,
    revokedAt: Date
  ): Promise<AgentCredentialRecord | null>;
  rotateAgentCredential(input: {
    organizationId: string;
    agentId: string;
    oldCredentialId: string;
    revokedAt: Date;
    newLabel: string;
    newKeyPrefix: string;
    newSecretHash: string;
    newExpiresAt: Date | null;
  }): Promise<{ revoked: AgentCredentialRecord; created: AgentCredentialRecord } | null>;
  touchAgentCredentialLastUsed(credentialId: string, usedAt: Date): Promise<void>;

  createSession(input: {
    userId: string;
    organizationId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<UserSessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<UserSessionRecord | null>;
  revokeSessionByTokenHash(tokenHash: string, revokedAt: Date): Promise<boolean>;
}

export class PrismaIdentityStore implements IdentityStore {
  constructor(private readonly db: PrismaClient) {}

  findUserByEmail(email: string): Promise<UserRecord | null> {
    return this.db.user.findUnique({ where: { email } });
  }

  findUserById(id: string): Promise<UserRecord | null> {
    return this.db.user.findUnique({ where: { id } });
  }

  createUser(input: { email: string; name: string; passwordHash: string }): Promise<UserRecord> {
    return this.db.user.create({ data: input });
  }

  async createUserWithOrganization(input: {
    email: string;
    name: string;
    passwordHash: string;
    organizationName: string;
    organizationSlug: string;
  }): Promise<{ user: UserRecord; organization: OrganizationRecord }> {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash: input.passwordHash,
        },
      });
      const organization = await tx.organization.create({
        data: {
          name: input.organizationName,
          slug: input.organizationSlug,
        },
      });
      await tx.membership.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          role: "OWNER",
        },
      });
      return { user, organization };
    });
  }

  async createOrganizationWithOwner(input: {
    userId: string;
    name: string;
    slug: string;
  }): Promise<OrganizationRecord> {
    return this.db.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: { name: input.name, slug: input.slug },
      });
      await tx.membership.create({
        data: {
          organizationId: organization.id,
          userId: input.userId,
          role: "OWNER",
        },
      });
      return organization;
    });
  }

  findOrganizationById(id: string): Promise<OrganizationRecord | null> {
    return this.db.organization.findUnique({ where: { id } });
  }

  findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null> {
    return this.db.organization.findUnique({ where: { slug } });
  }

  createOrganization(input: { name: string; slug: string }): Promise<OrganizationRecord> {
    return this.db.organization.create({ data: input });
  }

  findMembership(organizationId: string, userId: string): Promise<MembershipRecord | null> {
    return this.db.membership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      include: {
        user: { select: { id: true, email: true, name: true, isActive: true } },
        organization: true,
      },
    });
  }

  findMembershipById(organizationId: string, membershipId: string): Promise<MembershipRecord | null> {
    return this.db.membership.findFirst({
      where: { id: membershipId, organizationId },
      include: {
        user: { select: { id: true, email: true, name: true, isActive: true } },
      },
    });
  }

  listMembershipsForUser(userId: string): Promise<MembershipRecord[]> {
    return this.db.membership.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { createdAt: "asc" },
    });
  }

  listMembershipsForOrg(organizationId: string): Promise<MembershipRecord[]> {
    return this.db.membership.findMany({
      where: { organizationId },
      include: {
        user: { select: { id: true, email: true, name: true, isActive: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  countOwnersInOrg(organizationId: string): Promise<number> {
    return this.db.membership.count({
      where: { organizationId, role: "OWNER" },
    });
  }

  createMembership(input: {
    organizationId: string;
    userId: string;
    role: Role;
  }): Promise<MembershipRecord> {
    return this.db.membership.create({
      data: input,
      include: {
        user: { select: { id: true, email: true, name: true, isActive: true } },
        organization: true,
      },
    });
  }

  async updateMembershipRole(
    organizationId: string,
    membershipId: string,
    role: Role
  ): Promise<MembershipRecord | null> {
    const existing = await this.db.membership.findFirst({
      where: { id: membershipId, organizationId },
    });
    if (!existing) return null;
    return this.db.membership.update({
      where: { id: existing.id },
      data: { role },
      include: {
        user: { select: { id: true, email: true, name: true, isActive: true } },
      },
    });
  }

  listAgents(organizationId: string): Promise<AgentRecord[]> {
    return this.db.agent.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    });
  }

  findAgentById(organizationId: string, agentId: string): Promise<AgentRecord | null> {
    return this.db.agent.findFirst({
      where: { id: agentId, organizationId },
    });
  }

  findAgentBySlug(organizationId: string, slug: string): Promise<AgentRecord | null> {
    return this.db.agent.findUnique({
      where: { organizationId_slug: { organizationId, slug } },
    });
  }

  createAgent(input: {
    organizationId: string;
    slug: string;
    name: string;
    description?: string | null;
    roles: string[];
    allowedToolSlugs: string[];
    rateLimitPerMinute: number;
    dailyQuota: number;
  }): Promise<AgentRecord> {
    return this.db.agent.create({
      data: {
        organizationId: input.organizationId,
        slug: input.slug,
        name: input.name,
        description: input.description ?? null,
        roles: input.roles,
        allowedToolSlugs: input.allowedToolSlugs,
        rateLimitPerMinute: input.rateLimitPerMinute,
        dailyQuota: input.dailyQuota,
      },
    });
  }

  async updateAgent(
    organizationId: string,
    agentId: string,
    patch: Partial<{
      name: string;
      description: string | null;
      status: AgentStatus;
      roles: string[];
      allowedToolSlugs: string[];
      rateLimitPerMinute: number;
      dailyQuota: number;
    }>
  ): Promise<AgentRecord | null> {
    const existing = await this.db.agent.findFirst({
      where: { id: agentId, organizationId },
    });
    if (!existing) return null;
    return this.db.agent.update({
      where: { id: existing.id },
      data: patch,
    });
  }

  listAgentCredentials(organizationId: string, agentId: string): Promise<AgentCredentialRecord[]> {
    return this.db.agentCredential.findMany({
      where: { organizationId, agentId },
      orderBy: { createdAt: "desc" },
    });
  }

  findAgentCredentialById(
    organizationId: string,
    agentId: string,
    credentialId: string
  ): Promise<AgentCredentialRecord | null> {
    return this.db.agentCredential.findFirst({
      where: { id: credentialId, organizationId, agentId },
    });
  }

  findAgentCredentialByPrefix(keyPrefix: string): Promise<AgentCredentialRecord | null> {
    return this.db.agentCredential.findUnique({ where: { keyPrefix } });
  }

  createAgentCredential(input: {
    organizationId: string;
    agentId: string;
    label: string;
    keyPrefix: string;
    secretHash: string;
    expiresAt: Date | null;
  }): Promise<AgentCredentialRecord> {
    return this.db.agentCredential.create({ data: input });
  }

  async revokeAgentCredential(
    organizationId: string,
    agentId: string,
    credentialId: string,
    revokedAt: Date
  ): Promise<AgentCredentialRecord | null> {
    const existing = await this.db.agentCredential.findFirst({
      where: { id: credentialId, organizationId, agentId },
    });
    if (!existing) return null;
    return this.db.agentCredential.update({
      where: { id: existing.id },
      data: { revokedAt },
    });
  }

  async rotateAgentCredential(input: {
    organizationId: string;
    agentId: string;
    oldCredentialId: string;
    revokedAt: Date;
    newLabel: string;
    newKeyPrefix: string;
    newSecretHash: string;
    newExpiresAt: Date | null;
  }): Promise<{ revoked: AgentCredentialRecord; created: AgentCredentialRecord } | null> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.agentCredential.findFirst({
        where: {
          id: input.oldCredentialId,
          organizationId: input.organizationId,
          agentId: input.agentId,
        },
      });
      if (!existing) return null;

      const revoked = await tx.agentCredential.update({
        where: { id: existing.id },
        data: { revokedAt: existing.revokedAt ?? input.revokedAt },
      });

      const created = await tx.agentCredential.create({
        data: {
          organizationId: input.organizationId,
          agentId: input.agentId,
          label: input.newLabel,
          keyPrefix: input.newKeyPrefix,
          secretHash: input.newSecretHash,
          expiresAt: input.newExpiresAt,
        },
      });

      return { revoked, created };
    });
  }

  async touchAgentCredentialLastUsed(credentialId: string, usedAt: Date): Promise<void> {
    await this.db.agentCredential.update({
      where: { id: credentialId },
      data: { lastUsedAt: usedAt },
    });
  }

  async createSession(input: {
    userId: string;
    organizationId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<UserSessionRecord> {
    return this.db.userSession.create({
      data: {
        userId: input.userId,
        organizationId: input.organizationId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
    });
  }

  async findSessionByTokenHash(tokenHash: string): Promise<UserSessionRecord | null> {
    return this.db.userSession.findUnique({
      where: { tokenHash },
    });
  }

  async revokeSessionByTokenHash(tokenHash: string, revokedAt: Date): Promise<boolean> {
    const result = await this.db.userSession.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt },
    });
    return result.count > 0;
  }
}

/**
 * Deterministic in-memory IdentityStore for unit and service-level security tests
 * when PostgreSQL is not running. Never used by production route handlers.
 */
export class InMemoryIdentityStore implements IdentityStore {
  private users = new Map<string, UserRecord>();
  private orgs = new Map<string, OrganizationRecord>();
  private memberships = new Map<string, MembershipRecord>();
  private agents = new Map<string, AgentRecord>();
  private credentials = new Map<string, AgentCredentialRecord>();
  private sessions = new Map<string, UserSessionRecord>();

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    for (const u of this.users.values()) {
      if (u.email === email) return u;
    }
    return null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async createUser(input: { email: string; name: string; passwordHash: string }): Promise<UserRecord> {
    const rec: UserRecord = {
      id: `usr_${randomUUID()}`,
      email: input.email,
      name: input.name,
      passwordHash: input.passwordHash,
      isActive: true,
      createdAt: new Date(),
    };
    this.users.set(rec.id, rec);
    return rec;
  }

  async createUserWithOrganization(input: {
    email: string;
    name: string;
    passwordHash: string;
    organizationName: string;
    organizationSlug: string;
  }): Promise<{ user: UserRecord; organization: OrganizationRecord }> {
    const user = await this.createUser({
      email: input.email,
      name: input.name,
      passwordHash: input.passwordHash,
    });
    const organization = await this.createOrganization({
      name: input.organizationName,
      slug: input.organizationSlug,
    });
    await this.createMembership({
      organizationId: organization.id,
      userId: user.id,
      role: "OWNER",
    });
    return { user, organization };
  }

  async createOrganizationWithOwner(input: {
    userId: string;
    name: string;
    slug: string;
  }): Promise<OrganizationRecord> {
    const organization = await this.createOrganization({
      name: input.name,
      slug: input.slug,
    });
    await this.createMembership({
      organizationId: organization.id,
      userId: input.userId,
      role: "OWNER",
    });
    return organization;
  }

  async findOrganizationById(id: string): Promise<OrganizationRecord | null> {
    return this.orgs.get(id) ?? null;
  }

  async findOrganizationBySlug(slug: string): Promise<OrganizationRecord | null> {
    for (const o of this.orgs.values()) {
      if (o.slug === slug) return o;
    }
    return null;
  }

  async createOrganization(input: { name: string; slug: string }): Promise<OrganizationRecord> {
    const rec: OrganizationRecord = {
      id: `org_${randomUUID()}`,
      slug: input.slug,
      name: input.name,
      riskApprovalThreshold: 70,
      createdAt: new Date(),
    };
    this.orgs.set(rec.id, rec);
    return rec;
  }

  private hydrateMembership(m: MembershipRecord): MembershipRecord {
    const user = this.users.get(m.userId);
    const organization = this.orgs.get(m.organizationId);
    return {
      ...m,
      user: user
        ? { id: user.id, email: user.email, name: user.name, isActive: user.isActive }
        : undefined,
      organization,
    };
  }

  async findMembership(organizationId: string, userId: string): Promise<MembershipRecord | null> {
    for (const m of this.memberships.values()) {
      if (m.organizationId === organizationId && m.userId === userId) {
        return this.hydrateMembership(m);
      }
    }
    return null;
  }

  async findMembershipById(
    organizationId: string,
    membershipId: string
  ): Promise<MembershipRecord | null> {
    const m = this.memberships.get(membershipId);
    if (!m || m.organizationId !== organizationId) return null;
    return this.hydrateMembership(m);
  }

  async listMembershipsForUser(userId: string): Promise<MembershipRecord[]> {
    return [...this.memberships.values()]
      .filter((m) => m.userId === userId)
      .map((m) => this.hydrateMembership(m));
  }

  async listMembershipsForOrg(organizationId: string): Promise<MembershipRecord[]> {
    return [...this.memberships.values()]
      .filter((m) => m.organizationId === organizationId)
      .map((m) => this.hydrateMembership(m));
  }

  async countOwnersInOrg(organizationId: string): Promise<number> {
    let count = 0;
    for (const m of this.memberships.values()) {
      if (m.organizationId === organizationId && m.role === "OWNER") count += 1;
    }
    return count;
  }

  async createMembership(input: {
    organizationId: string;
    userId: string;
    role: Role;
  }): Promise<MembershipRecord> {
    const rec: MembershipRecord = {
      id: `mem_${randomUUID()}`,
      organizationId: input.organizationId,
      userId: input.userId,
      role: input.role,
      createdAt: new Date(),
    };
    this.memberships.set(rec.id, rec);
    return this.hydrateMembership(rec);
  }

  async updateMembershipRole(
    organizationId: string,
    membershipId: string,
    role: Role
  ): Promise<MembershipRecord | null> {
    const m = this.memberships.get(membershipId);
    if (!m || m.organizationId !== organizationId) return null;
    const updated: MembershipRecord = { ...m, role };
    this.memberships.set(membershipId, updated);
    return this.hydrateMembership(updated);
  }

  async listAgents(organizationId: string): Promise<AgentRecord[]> {
    return [...this.agents.values()].filter((a) => a.organizationId === organizationId);
  }

  async findAgentById(organizationId: string, agentId: string): Promise<AgentRecord | null> {
    const a = this.agents.get(agentId);
    if (!a || a.organizationId !== organizationId) return null;
    return a;
  }

  async findAgentBySlug(organizationId: string, slug: string): Promise<AgentRecord | null> {
    for (const a of this.agents.values()) {
      if (a.organizationId === organizationId && a.slug === slug) return a;
    }
    return null;
  }

  async createAgent(input: {
    organizationId: string;
    slug: string;
    name: string;
    description?: string | null;
    roles: string[];
    allowedToolSlugs: string[];
    rateLimitPerMinute: number;
    dailyQuota: number;
  }): Promise<AgentRecord> {
    const now = new Date();
    const rec: AgentRecord = {
      id: `agt_${randomUUID()}`,
      organizationId: input.organizationId,
      slug: input.slug,
      name: input.name,
      description: input.description ?? null,
      status: "ACTIVE",
      roles: [...input.roles],
      allowedToolSlugs: [...input.allowedToolSlugs],
      rateLimitPerMinute: input.rateLimitPerMinute,
      dailyQuota: input.dailyQuota,
      createdAt: now,
      updatedAt: now,
    };
    this.agents.set(rec.id, rec);
    return rec;
  }

  async updateAgent(
    organizationId: string,
    agentId: string,
    patch: Partial<{
      name: string;
      description: string | null;
      status: AgentStatus;
      roles: string[];
      allowedToolSlugs: string[];
      rateLimitPerMinute: number;
      dailyQuota: number;
    }>
  ): Promise<AgentRecord | null> {
    const existing = this.agents.get(agentId);
    if (!existing || existing.organizationId !== organizationId) return null;
    const updated: AgentRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.agents.set(agentId, updated);
    return updated;
  }

  async listAgentCredentials(
    organizationId: string,
    agentId: string
  ): Promise<AgentCredentialRecord[]> {
    return [...this.credentials.values()].filter(
      (c) => c.organizationId === organizationId && c.agentId === agentId
    );
  }

  async findAgentCredentialById(
    organizationId: string,
    agentId: string,
    credentialId: string
  ): Promise<AgentCredentialRecord | null> {
    const c = this.credentials.get(credentialId);
    if (!c || c.organizationId !== organizationId || c.agentId !== agentId) return null;
    return c;
  }

  async findAgentCredentialByPrefix(keyPrefix: string): Promise<AgentCredentialRecord | null> {
    for (const c of this.credentials.values()) {
      if (c.keyPrefix === keyPrefix) return c;
    }
    return null;
  }

  async createAgentCredential(input: {
    organizationId: string;
    agentId: string;
    label: string;
    keyPrefix: string;
    secretHash: string;
    expiresAt: Date | null;
  }): Promise<AgentCredentialRecord> {
    const rec: AgentCredentialRecord = {
      id: `crd_${randomUUID()}`,
      organizationId: input.organizationId,
      agentId: input.agentId,
      label: input.label,
      keyPrefix: input.keyPrefix,
      secretHash: input.secretHash,
      lastUsedAt: null,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.credentials.set(rec.id, rec);
    return rec;
  }

  async revokeAgentCredential(
    organizationId: string,
    agentId: string,
    credentialId: string,
    revokedAt: Date
  ): Promise<AgentCredentialRecord | null> {
    const c = this.credentials.get(credentialId);
    if (!c || c.organizationId !== organizationId || c.agentId !== agentId) return null;
    const updated: AgentCredentialRecord = { ...c, revokedAt };
    this.credentials.set(credentialId, updated);
    return updated;
  }

  async rotateAgentCredential(input: {
    organizationId: string;
    agentId: string;
    oldCredentialId: string;
    revokedAt: Date;
    newLabel: string;
    newKeyPrefix: string;
    newSecretHash: string;
    newExpiresAt: Date | null;
  }): Promise<{ revoked: AgentCredentialRecord; created: AgentCredentialRecord } | null> {
    const existing = this.credentials.get(input.oldCredentialId);
    if (
      !existing ||
      existing.organizationId !== input.organizationId ||
      existing.agentId !== input.agentId
    ) {
      return null;
    }
    const revoked: AgentCredentialRecord = {
      ...existing,
      revokedAt: existing.revokedAt ?? input.revokedAt,
    };
    this.credentials.set(existing.id, revoked);

    const created = await this.createAgentCredential({
      organizationId: input.organizationId,
      agentId: input.agentId,
      label: input.newLabel,
      keyPrefix: input.newKeyPrefix,
      secretHash: input.newSecretHash,
      expiresAt: input.newExpiresAt,
    });
    return { revoked, created };
  }

  async touchAgentCredentialLastUsed(credentialId: string, usedAt: Date): Promise<void> {
    const c = this.credentials.get(credentialId);
    if (c) {
      this.credentials.set(credentialId, { ...c, lastUsedAt: usedAt });
    }
  }

  async createSession(input: {
    userId: string;
    organizationId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<UserSessionRecord> {
    const record: UserSessionRecord = {
      id: randomUUID(),
      userId: input.userId,
      organizationId: input.organizationId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      lastSeenAt: null,
      createdAt: new Date(),
    };
    this.sessions.set(input.tokenHash, record);
    return record;
  }

  async findSessionByTokenHash(tokenHash: string): Promise<UserSessionRecord | null> {
    return this.sessions.get(tokenHash) ?? null;
  }

  async revokeSessionByTokenHash(tokenHash: string, revokedAt: Date): Promise<boolean> {
    const existing = this.sessions.get(tokenHash);
    if (!existing || existing.revokedAt !== null) {
      return false;
    }
    this.sessions.set(tokenHash, { ...existing, revokedAt });
    return true;
  }
}
