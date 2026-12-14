import {
  AddMemberRequestSchema,
  CreateAgentRequestSchema,
  CreateOrganizationRequestSchema,
  IssueAgentCredentialRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  RotateAgentCredentialRequestSchema,
  UpdateAgentRequestSchema,
  UpdateMemberRoleRequestSchema,
  type AddMemberRequest,
  type CreateAgentRequest,
  type CreateOrganizationRequest,
  type IssueAgentCredentialRequest,
  type LoginRequest,
  type RegisterRequest,
  type Role,
  type RotateAgentCredentialRequest,
  type UpdateAgentRequest,
  type UpdateMemberRoleRequest,
} from "@mandate/shared-types";
import {
  generateCredentialTokenAsync,
  hashSecretAsync,
  verifySecretAsync,
} from "./crypto";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "./errors";
import type {
  AgentCredentialRecord,
  AgentRecord,
  IdentityStore,
  MembershipRecord,
  OrganizationRecord,
} from "./identity-store";
import { assertCanManageRole, assertPermission } from "./rbac";
import {
  DEFAULT_SESSION_TTL_SECONDS,
  createSessionToken,
  hashSessionToken,
  verifySessionToken,
} from "./session";

const AGENT_TOKEN_PREFIX = "mdt_ag";
// Precomputed dummy scrypt hash used when a login email does not exist to equalize timing.
const DUMMY_PASSWORD_HASH =
  "scrypt$00000000000000000000000000000000$" + "0".repeat(128);

export interface AuthenticatedHuman {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  role: Role;
}

export interface AuthenticatedAgent {
  organizationId: string;
  agentId: string;
  agentSlug: string;
  agentName: string;
  credentialId: string;
  roles: string[];
  allowedToolSlugs: string[];
  rateLimitPerMinute: number;
  dailyQuota: number;
}

export interface PublicAgentCredential {
  id: string;
  agentId: string;
  label: string;
  keyPrefix: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

function toPublicCredential(c: AgentCredentialRecord): PublicAgentCredential {
  return {
    id: c.id,
    agentId: c.agentId,
    label: c.label,
    keyPrefix: c.keyPrefix,
    lastUsedAt: c.lastUsedAt,
    expiresAt: c.expiresAt,
    revokedAt: c.revokedAt,
    createdAt: c.createdAt,
  };
}

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base.length >= 2 ? base : "workspace";
}

export class IdentityService {
  constructor(
    private readonly store: IdentityStore,
    private readonly sessionSecret: string
  ) {}

  async registerUser(rawInput: RegisterRequest): Promise<{
    sessionToken: string;
    user: { id: string; email: string; name: string };
    organization: OrganizationRecord;
    role: Role;
  }> {
    const input = RegisterRequestSchema.parse(rawInput);

    const existingUser = await this.store.findUserByEmail(input.email);
    if (existingUser) {
      throw new ConflictError("An account with this email already exists", "EMAIL_EXISTS");
    }

    const orgName = input.organizationName ?? `${input.name}'s Workspace`;
    let orgSlug = input.organizationSlug ?? slugifyName(orgName);

    const existingOrg = await this.store.findOrganizationBySlug(orgSlug);
    if (existingOrg) {
      if (input.organizationSlug) {
        throw new ConflictError("Organization slug is already taken", "ORG_SLUG_EXISTS");
      }
      orgSlug = `${orgSlug}-${Math.floor(1000 + Math.random() * 9000)}`;
    }

    const passwordHash = await hashSecretAsync(input.password);
    const { user, organization } = await this.store.createUserWithOrganization({
      email: input.email,
      name: input.name,
      passwordHash,
      organizationName: orgName,
      organizationSlug: orgSlug,
    });

    const nowMs = Date.now();
    const sessionToken = createSessionToken(
      { userId: user.id, organizationId: organization.id, nowMs },
      this.sessionSecret
    );
    await this.store.createSession({
      userId: user.id,
      organizationId: organization.id,
      tokenHash: hashSessionToken(sessionToken),
      expiresAt: new Date(nowMs + DEFAULT_SESSION_TTL_SECONDS * 1000),
    });

    return {
      sessionToken,
      user: { id: user.id, email: user.email, name: user.name },
      organization,
      role: "OWNER",
    };
  }

  async loginUser(rawInput: LoginRequest): Promise<{
    sessionToken: string;
    user: { id: string; email: string; name: string };
    organization: OrganizationRecord;
    role: Role;
  }> {
    const input = LoginRequestSchema.parse(rawInput);
    const user = await this.store.findUserByEmail(input.email);

    const passwordValid = await verifySecretAsync(
      input.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH
    );
    if (!user || !user.isActive || !passwordValid) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const memberships = await this.store.listMembershipsForUser(user.id);
    if (memberships.length === 0) {
      throw new ForbiddenError("User does not belong to any organization");
    }

    const selected = input.organizationId
      ? memberships.find((m) => m.organizationId === input.organizationId)
      : memberships[0];

    if (!selected || !selected.organization) {
      throw new ForbiddenError("User is not a member of the requested organization");
    }

    const nowMs = Date.now();
    const sessionToken = createSessionToken(
      { userId: user.id, organizationId: selected.organizationId, nowMs },
      this.sessionSecret
    );
    await this.store.createSession({
      userId: user.id,
      organizationId: selected.organizationId,
      tokenHash: hashSessionToken(sessionToken),
      expiresAt: new Date(nowMs + DEFAULT_SESSION_TTL_SECONDS * 1000),
    });

    return {
      sessionToken,
      user: { id: user.id, email: user.email, name: user.name },
      organization: selected.organization,
      role: selected.role,
    };
  }

  async logoutSession(token: string, nowMs: number = Date.now()): Promise<{ revoked: boolean }> {
    if (!token || typeof token !== "string") {
      return { revoked: false };
    }
    const tokenHash = hashSessionToken(token);
    const revoked = await this.store.revokeSessionByTokenHash(tokenHash, new Date(nowMs));
    return { revoked };
  }

  async resolveSession(token: string, nowMs: number = Date.now()): Promise<AuthenticatedHuman> {
    const claims = verifySessionToken(token, this.sessionSecret, nowMs);
    const sessionRecord = await this.store.findSessionByTokenHash(hashSessionToken(token));
    if (
      !sessionRecord ||
      sessionRecord.revokedAt !== null ||
      sessionRecord.userId !== claims.sub ||
      sessionRecord.organizationId !== claims.orgId
    ) {
      throw new UnauthorizedError("Session has been revoked or is invalid", "SESSION_REVOKED");
    }
    if (sessionRecord.expiresAt.getTime() <= nowMs) {
      throw new UnauthorizedError("Session expired", "SESSION_EXPIRED");
    }

    const user = await this.store.findUserById(claims.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedError("User account is inactive or missing");
    }

    const membership = await this.store.findMembership(claims.orgId, user.id);
    if (!membership || !membership.organization) {
      throw new UnauthorizedError("Organization membership is no longer valid");
    }

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      organizationId: membership.organizationId,
      organizationSlug: membership.organization.slug,
      organizationName: membership.organization.name,
      role: membership.role,
    };
  }

  async listOrganizationsForUser(actor: AuthenticatedHuman): Promise<
    Array<{ organization: OrganizationRecord; role: Role }>
  > {
    const memberships = await this.store.listMembershipsForUser(actor.userId);
    return memberships
      .filter((m): m is MembershipRecord & { organization: OrganizationRecord } =>
        Boolean(m.organization)
      )
      .map((m) => ({ organization: m.organization, role: m.role }));
  }

  async createOrganization(
    actor: AuthenticatedHuman,
    rawInput: CreateOrganizationRequest
  ): Promise<{ organization: OrganizationRecord; role: Role }> {
    const input = CreateOrganizationRequestSchema.parse(rawInput);
    const existing = await this.store.findOrganizationBySlug(input.slug);
    if (existing) {
      throw new ConflictError("Organization slug already exists", "ORG_SLUG_EXISTS");
    }
    const organization = await this.store.createOrganizationWithOwner({
      userId: actor.userId,
      name: input.name,
      slug: input.slug,
    });
    return { organization, role: "OWNER" };
  }

  private assertSameTenant(actor: AuthenticatedHuman, organizationId: string): void {
    if (actor.organizationId !== organizationId) {
      throw new ForbiddenError("Cross-tenant access denied", "TENANT_MISMATCH");
    }
  }

  async listMembers(
    actor: AuthenticatedHuman,
    organizationId: string
  ): Promise<MembershipRecord[]> {
    this.assertSameTenant(actor, organizationId);
    assertPermission(actor.role, "org:read");
    return this.store.listMembershipsForOrg(organizationId);
  }

  async addMember(
    actor: AuthenticatedHuman,
    organizationId: string,
    rawInput: AddMemberRequest
  ): Promise<MembershipRecord> {
    this.assertSameTenant(actor, organizationId);
    const input = AddMemberRequestSchema.parse(rawInput);
    assertCanManageRole(actor.role, null, input.role);

    const targetUser = await this.store.findUserByEmail(input.email);
    if (!targetUser) {
      throw new NotFoundError("Target user not found");
    }

    const existing = await this.store.findMembership(organizationId, targetUser.id);
    if (existing) {
      throw new ConflictError("User is already a member of this organization");
    }

    return this.store.createMembership({
      organizationId,
      userId: targetUser.id,
      role: input.role,
    });
  }

  async updateMemberRole(
    actor: AuthenticatedHuman,
    organizationId: string,
    membershipId: string,
    rawInput: UpdateMemberRoleRequest
  ): Promise<MembershipRecord> {
    this.assertSameTenant(actor, organizationId);
    const input = UpdateMemberRoleRequestSchema.parse(rawInput);

    const target = await this.store.findMembershipById(organizationId, membershipId);
    if (!target) {
      throw new NotFoundError("Membership not found");
    }

    assertCanManageRole(actor.role, target.role, input.role);

    if (target.role === "OWNER" && input.role !== "OWNER") {
      const ownerCount = await this.store.countOwnersInOrg(organizationId);
      if (ownerCount <= 1) {
        throw new ConflictError(
          "Cannot demote the last OWNER of an organization",
          "LAST_OWNER_PROTECTED"
        );
      }
    }

    const updated = await this.store.updateMembershipRole(organizationId, membershipId, input.role);
    if (!updated) {
      throw new NotFoundError("Membership not found");
    }
    return updated;
  }

  async listAgents(actor: AuthenticatedHuman): Promise<AgentRecord[]> {
    assertPermission(actor.role, "agent:read");
    return this.store.listAgents(actor.organizationId);
  }

  async getAgent(actor: AuthenticatedHuman, agentId: string): Promise<AgentRecord> {
    assertPermission(actor.role, "agent:read");
    const agent = await this.store.findAgentById(actor.organizationId, agentId);
    if (!agent) {
      throw new NotFoundError("Agent not found");
    }
    return agent;
  }

  async createAgent(
    actor: AuthenticatedHuman,
    rawInput: CreateAgentRequest
  ): Promise<AgentRecord> {
    assertPermission(actor.role, "agent:write");
    const input = CreateAgentRequestSchema.parse(rawInput);

    const existing = await this.store.findAgentBySlug(actor.organizationId, input.slug);
    if (existing) {
      throw new ConflictError("An agent with this slug already exists in your organization");
    }

    return this.store.createAgent({
      organizationId: actor.organizationId,
      slug: input.slug,
      name: input.name,
      description: input.description ?? null,
      roles: input.roles,
      allowedToolSlugs: input.allowedToolSlugs,
      rateLimitPerMinute: input.rateLimitPerMinute,
      dailyQuota: input.dailyQuota,
    });
  }

  async updateAgent(
    actor: AuthenticatedHuman,
    agentId: string,
    rawInput: UpdateAgentRequest
  ): Promise<AgentRecord> {
    assertPermission(actor.role, "agent:write");
    const input = UpdateAgentRequestSchema.parse(rawInput);

    const updated = await this.store.updateAgent(actor.organizationId, agentId, input);
    if (!updated) {
      throw new NotFoundError("Agent not found");
    }
    return updated;
  }

  async listAgentCredentials(
    actor: AuthenticatedHuman,
    agentId: string
  ): Promise<PublicAgentCredential[]> {
    assertPermission(actor.role, "agent:read");
    const agent = await this.store.findAgentById(actor.organizationId, agentId);
    if (!agent) {
      throw new NotFoundError("Agent not found");
    }
    const creds = await this.store.listAgentCredentials(actor.organizationId, agentId);
    return creds.map(toPublicCredential);
  }

  async issueAgentCredential(
    actor: AuthenticatedHuman,
    agentId: string,
    rawInput: IssueAgentCredentialRequest,
    nowMs: number = Date.now()
  ): Promise<{ credential: PublicAgentCredential; rawToken: string }> {
    assertPermission(actor.role, "agent:manage_credentials");
    const input = IssueAgentCredentialRequestSchema.parse(rawInput);

    const agent = await this.store.findAgentById(actor.organizationId, agentId);
    if (!agent) {
      throw new NotFoundError("Agent not found");
    }
    if (agent.status === "REVOKED") {
      throw new ConflictError("Cannot issue credentials for a revoked agent", "AGENT_REVOKED");
    }

    const { rawToken, keyPrefix, secretHash } =
      await generateCredentialTokenAsync(AGENT_TOKEN_PREFIX);
    const expiresAt = input.expiresInDays
      ? new Date(nowMs + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const created = await this.store.createAgentCredential({
      organizationId: actor.organizationId,
      agentId: agent.id,
      label: input.label,
      keyPrefix,
      secretHash,
      expiresAt,
    });

    return {
      credential: toPublicCredential(created),
      rawToken,
    };
  }

  async revokeAgentCredential(
    actor: AuthenticatedHuman,
    agentId: string,
    credentialId: string,
    nowMs: number = Date.now()
  ): Promise<PublicAgentCredential> {
    assertPermission(actor.role, "agent:manage_credentials");

    const revoked = await this.store.revokeAgentCredential(
      actor.organizationId,
      agentId,
      credentialId,
      new Date(nowMs)
    );
    if (!revoked) {
      throw new NotFoundError("Agent credential not found");
    }
    return toPublicCredential(revoked);
  }

  async rotateAgentCredential(
    actor: AuthenticatedHuman,
    agentId: string,
    credentialId: string,
    rawInput: RotateAgentCredentialRequest = {},
    nowMs: number = Date.now()
  ): Promise<{
    revokedCredential: PublicAgentCredential;
    newCredential: PublicAgentCredential;
    rawToken: string;
  }> {
    assertPermission(actor.role, "agent:manage_credentials");
    const input = RotateAgentCredentialRequestSchema.parse(rawInput);

    const agent = await this.store.findAgentById(actor.organizationId, agentId);
    if (!agent) {
      throw new NotFoundError("Agent not found");
    }
    if (agent.status === "REVOKED") {
      throw new ConflictError("Cannot rotate credentials for a revoked agent", "AGENT_REVOKED");
    }

    const existing = await this.store.findAgentCredentialById(
      actor.organizationId,
      agentId,
      credentialId
    );
    if (!existing) {
      throw new NotFoundError("Agent credential not found");
    }

    const { rawToken, keyPrefix, secretHash } =
      await generateCredentialTokenAsync(AGENT_TOKEN_PREFIX);
    const expiresAt = input.expiresInDays
      ? new Date(nowMs + input.expiresInDays * 24 * 60 * 60 * 1000)
      : existing.expiresAt;

    const rotated = await this.store.rotateAgentCredential({
      organizationId: actor.organizationId,
      agentId: agent.id,
      oldCredentialId: credentialId,
      revokedAt: new Date(nowMs),
      newLabel: input.label ?? `${existing.label} (rotated)`,
      newKeyPrefix: keyPrefix,
      newSecretHash: secretHash,
      newExpiresAt: expiresAt,
    });

    if (!rotated) {
      throw new NotFoundError("Agent credential not found");
    }

    return {
      revokedCredential: toPublicCredential(rotated.revoked),
      newCredential: toPublicCredential(rotated.created),
      rawToken,
    };
  }

  async authenticateAgentToken(
    rawToken: string,
    nowMs: number = Date.now()
  ): Promise<AuthenticatedAgent> {
    if (!rawToken || !rawToken.startsWith(`${AGENT_TOKEN_PREFIX}_`)) {
      throw new UnauthorizedError("Invalid agent credential", "INVALID_AGENT_CREDENTIAL");
    }

    const keyPrefix = rawToken.slice(0, AGENT_TOKEN_PREFIX.length + 9);
    const credential = await this.store.findAgentCredentialByPrefix(keyPrefix);
    if (!credential) {
      throw new UnauthorizedError("Invalid agent credential", "INVALID_AGENT_CREDENTIAL");
    }

    if (!(await verifySecretAsync(rawToken, credential.secretHash))) {
      throw new UnauthorizedError("Invalid agent credential", "INVALID_AGENT_CREDENTIAL");
    }

    if (credential.revokedAt !== null) {
      throw new UnauthorizedError("Agent credential has been revoked", "CREDENTIAL_REVOKED");
    }

    if (credential.expiresAt !== null && credential.expiresAt.getTime() <= nowMs) {
      throw new UnauthorizedError("Agent credential has expired", "CREDENTIAL_EXPIRED");
    }

    const agent = await this.store.findAgentById(credential.organizationId, credential.agentId);
    if (!agent || agent.status !== "ACTIVE") {
      throw new ForbiddenError("Agent is not active", "AGENT_INACTIVE");
    }

    await this.store.touchAgentCredentialLastUsed(credential.id, new Date(nowMs));

    return {
      organizationId: agent.organizationId,
      agentId: agent.id,
      agentSlug: agent.slug,
      agentName: agent.name,
      credentialId: credential.id,
      roles: agent.roles,
      allowedToolSlugs: agent.allowedToolSlugs,
      rateLimitPerMinute: agent.rateLimitPerMinute,
      dailyQuota: agent.dailyQuota,
    };
  }
}
