import type { Prisma, PrismaClient } from "@prisma/client";
import {
  evaluatePolicies,
  validatePolicyDocument,
  type PolicyDocument,
  type PolicyEvaluationOutput,
  type PolicyValidationResult,
  type VersionedPolicy,
} from "@mandate/policy-engine";
import { calculateRiskScore, type RiskAssessmentResult } from "@mandate/risk-engine";
import {
  ActivatePolicyRequestSchema,
  CreatePolicyRequestSchema,
  CreatePolicyVersionRequestSchema,
  EvaluatePolicyRequestSchema,
  hashCanonicalPayload,
  PublishPolicyRequestSchema,
  type ActivatePolicyRequest,
  type CreatePolicyRequest,
  type CreatePolicyVersionRequest,
  type EvaluatePolicyRequest,
  type PublishPolicyRequest,
} from "@mandate/shared-types";
import { appendAuditEvent } from "./audit-writer";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "./errors";
import type { AuthenticatedAgent, AuthenticatedHuman } from "./identity-service";
import { assertPermission } from "./rbac";

export interface PolicySummary {
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  description: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  currentActiveVersionId: string | null;
  isEnabled: boolean;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PolicyVersionSummary {
  id: string;
  organizationId: string;
  policyId: string;
  versionNumber: number;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  documentJson: PolicyDocument;
  documentHash: string;
  isActive: boolean;
  createdById: string | null;
  publishedById: string | null;
  publishedAt: Date | null;
  createdAt: Date;
}

export interface EvaluationEvidenceRecord {
  id: string;
  organizationId: string;
  agentId: string | null;
  toolSlug: string;
  actionName: string | null;
  policyId: string | null;
  policyVersionId: string | null;
  policyVersionNumber: number | null;
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  reason: string;
  defaultDenied: boolean;
  contextHash: string;
  matchedRulesJson: unknown;
  traceJson: unknown;
  policyVersionIds: string[];
  riskScore: number | null;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
  createdAt: Date;
}

export class PolicyService {
  constructor(private readonly db: PrismaClient) {}

  validatePolicy(rawDocument: unknown): PolicyValidationResult {
    return validatePolicyDocument(rawDocument);
  }

  async createPolicy(
    actor: AuthenticatedHuman,
    rawInput: CreatePolicyRequest
  ): Promise<{ policy: PolicySummary; version: PolicyVersionSummary }> {
    assertPermission(actor.role, "policy:write");
    const input = CreatePolicyRequestSchema.parse(rawInput);

    const validation = validatePolicyDocument(input.document);
    if (!validation.valid || !validation.document) {
      throw new ValidationError("Invalid policy document", { errors: validation.errors });
    }

    const existing = await this.db.policy.findUnique({
      where: {
        organizationId_slug: {
          organizationId: actor.organizationId,
          slug: input.slug,
        },
      },
    });
    if (existing) {
      throw new ConflictError("A policy with this slug already exists in your organization");
    }

    const documentHash = hashCanonicalPayload(validation.document);

    const created = await this.db.$transaction(async (tx) => {
      const policy = await tx.policy.create({
        data: {
          organizationId: actor.organizationId,
          slug: input.slug,
          name: input.name,
          description: input.description ?? null,
          status: "DRAFT",
          isEnabled: true,
          createdById: actor.userId,
        },
      });

      const version = await tx.policyVersion.create({
        data: {
          organizationId: actor.organizationId,
          policyId: policy.id,
          versionNumber: 1,
          status: "DRAFT",
          documentJson: validation.document as unknown as Prisma.InputJsonValue,
          documentHash,
          isActive: false,
          createdById: actor.userId,
        },
      });

      return { policy, version };
    });

    await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "POLICY_CREATED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "POLICY",
      resourceId: created.policy.id,
      payload: {
        policySlug: created.policy.slug,
        versionId: created.version.id,
        versionNumber: 1,
        documentHash,
      },
    });

    return {
      policy: created.policy,
      version: {
        ...created.version,
        documentJson: validation.document,
      },
    };
  }

  async listPolicies(actor: AuthenticatedHuman): Promise<PolicySummary[]> {
    assertPermission(actor.role, "policy:read");
    return this.db.policy.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: { createdAt: "desc" },
    });
  }

  async getPolicy(
    actor: AuthenticatedHuman,
    policyId: string
  ): Promise<{ policy: PolicySummary; versions: PolicyVersionSummary[] }> {
    assertPermission(actor.role, "policy:read");
    const policy = await this.db.policy.findFirst({
      where: { id: policyId, organizationId: actor.organizationId },
      include: {
        versions: { orderBy: { versionNumber: "desc" } },
      },
    });
    if (!policy) {
      throw new NotFoundError("Policy not found");
    }

    const { versions, ...summary } = policy;
    return {
      policy: summary,
      versions: versions.map((v) => ({
        ...v,
        documentJson: v.documentJson as unknown as PolicyDocument,
      })),
    };
  }

  async listPolicyVersions(
    actor: AuthenticatedHuman,
    policyId: string
  ): Promise<PolicyVersionSummary[]> {
    const { versions } = await this.getPolicy(actor, policyId);
    return versions;
  }

  /**
   * Creates a new immutable draft version with atomic next-version allocation
   * and retry on concurrent version-number collision.
   */
  async createPolicyVersion(
    actor: AuthenticatedHuman,
    policyId: string,
    rawInput: CreatePolicyVersionRequest
  ): Promise<PolicyVersionSummary> {
    assertPermission(actor.role, "policy:write");
    const input = CreatePolicyVersionRequestSchema.parse(rawInput);

    const validation = validatePolicyDocument(input.document);
    if (!validation.valid || !validation.document) {
      throw new ValidationError("Invalid policy document", { errors: validation.errors });
    }

    const documentHash = hashCanonicalPayload(validation.document);
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const version = await this.db.$transaction(async (tx) => {
          const policy = await tx.policy.findFirst({
            where: { id: policyId, organizationId: actor.organizationId },
          });
          if (!policy) {
            throw new NotFoundError("Policy not found");
          }
          if (policy.status === "ARCHIVED") {
            throw new ConflictError("Cannot create versions on an archived policy", "POLICY_ARCHIVED");
          }

          const latest = await tx.policyVersion.findFirst({
            where: { policyId: policy.id, organizationId: actor.organizationId },
            orderBy: { versionNumber: "desc" },
            select: { versionNumber: true },
          });

          const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;

          return tx.policyVersion.create({
            data: {
              organizationId: actor.organizationId,
              policyId: policy.id,
              versionNumber: nextVersionNumber,
              status: "DRAFT",
              documentJson: validation.document as unknown as Prisma.InputJsonValue,
              documentHash,
              isActive: false,
              createdById: actor.userId,
            },
          });
        });

        await appendAuditEvent(this.db, {
          organizationId: actor.organizationId,
          eventType: "POLICY_VERSION_CREATED",
          actorType: "USER",
          actorId: actor.userId,
          resourceType: "POLICY_VERSION",
          resourceId: version.id,
          payload: {
            policyId,
            versionNumber: version.versionNumber,
            documentHash,
          },
        });

        return {
          ...version,
          documentJson: validation.document,
        };
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === "P2002" && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }

    throw new ConflictError("Concurrent policy version creation conflict; please retry");
  }

  /**
   * Publishes a DRAFT policy version, making it permanently immutable.
   * Rejects attempts to republish or modify an already PUBLISHED version.
   */
  async publishPolicy(
    actor: AuthenticatedHuman,
    policyId: string,
    rawInput: PublishPolicyRequest = {}
  ): Promise<PolicyVersionSummary> {
    assertPermission(actor.role, "policy:publish");
    const input = PublishPolicyRequestSchema.parse(rawInput);

    const published = await this.db.$transaction(async (tx) => {
      const policy = await tx.policy.findFirst({
        where: { id: policyId, organizationId: actor.organizationId },
      });
      if (!policy) {
        throw new NotFoundError("Policy not found");
      }
      if (policy.status === "ARCHIVED") {
        throw new ConflictError("Cannot publish versions of an archived policy", "POLICY_ARCHIVED");
      }

      const target = input.versionId
        ? await tx.policyVersion.findFirst({
            where: {
              id: input.versionId,
              policyId: policy.id,
              organizationId: actor.organizationId,
            },
          })
        : input.versionNumber !== undefined
          ? await tx.policyVersion.findUnique({
              where: {
                policyId_versionNumber: {
                  policyId: policy.id,
                  versionNumber: input.versionNumber,
                },
              },
            })
          : await tx.policyVersion.findFirst({
              where: {
                policyId: policy.id,
                organizationId: actor.organizationId,
                status: "DRAFT",
              },
              orderBy: { versionNumber: "desc" },
            });

      if (!target || target.organizationId !== actor.organizationId) {
        throw new NotFoundError("Target policy version not found");
      }

      if (target.status === "PUBLISHED") {
        throw new ConflictError(
          "Published policy versions are immutable and cannot be re-published or modified",
          "VERSION_IMMUTABLE"
        );
      }
      if (target.status === "ARCHIVED") {
        throw new ConflictError("Archived policy versions cannot be published", "VERSION_ARCHIVED");
      }

      const validation = validatePolicyDocument(target.documentJson);
      if (!validation.valid) {
        throw new ValidationError("Policy version failed validation prior to publication", {
          errors: validation.errors,
        });
      }

      const updated = await tx.policyVersion.updateMany({
        where: {
          id: target.id,
          organizationId: actor.organizationId,
          status: "DRAFT",
        },
        data: {
          status: "PUBLISHED",
          publishedById: actor.userId,
          publishedAt: new Date(),
        },
      });

      if (updated.count !== 1) {
        throw new ConflictError(
          "Policy version was concurrently published or modified",
          "CONCURRENT_PUBLISH"
        );
      }

      const fresh = await tx.policyVersion.findUniqueOrThrow({ where: { id: target.id } });
      return fresh;
    });

    await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "POLICY_VERSION_PUBLISHED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "POLICY_VERSION",
      resourceId: published.id,
      payload: {
        policyId,
        versionNumber: published.versionNumber,
        documentHash: published.documentHash,
      },
    });

    return {
      ...published,
      documentJson: published.documentJson as unknown as PolicyDocument,
    };
  }

  /**
   * Activates a PUBLISHED policy version atomically within a transaction.
   * Draft or archived versions cannot be activated.
   */
  async activatePolicy(
    actor: AuthenticatedHuman,
    policyId: string,
    rawInput: ActivatePolicyRequest = {}
  ): Promise<{ policy: PolicySummary; activeVersion: PolicyVersionSummary }> {
    assertPermission(actor.role, "policy:publish");
    const input = ActivatePolicyRequestSchema.parse(rawInput);

    const result = await this.db.$transaction(async (tx) => {
      const policy = await tx.policy.findFirst({
        where: { id: policyId, organizationId: actor.organizationId },
      });
      if (!policy) {
        throw new NotFoundError("Policy not found");
      }
      if (policy.status === "ARCHIVED") {
        throw new ConflictError("Archived policies cannot be activated", "POLICY_ARCHIVED");
      }

      const target = input.versionId
        ? await tx.policyVersion.findFirst({
            where: {
              id: input.versionId,
              policyId: policy.id,
              organizationId: actor.organizationId,
            },
          })
        : input.versionNumber !== undefined
          ? await tx.policyVersion.findUnique({
              where: {
                policyId_versionNumber: {
                  policyId: policy.id,
                  versionNumber: input.versionNumber,
                },
              },
            })
          : await tx.policyVersion.findFirst({
              where: {
                policyId: policy.id,
                organizationId: actor.organizationId,
                status: "PUBLISHED",
              },
              orderBy: { versionNumber: "desc" },
            });

      if (!target || target.organizationId !== actor.organizationId) {
        throw new NotFoundError("Published policy version not found for activation");
      }

      if (target.status !== "PUBLISHED") {
        throw new ConflictError(
          "Only PUBLISHED policy versions can be activated",
          "VERSION_NOT_PUBLISHED"
        );
      }

      await tx.policyVersion.updateMany({
        where: {
          policyId: policy.id,
          organizationId: actor.organizationId,
          isActive: true,
        },
        data: { isActive: false },
      });

      const activeVersion = await tx.policyVersion.update({
        where: { id: target.id },
        data: { isActive: true },
      });

      const updatedPolicy = await tx.policy.update({
        where: { id: policy.id },
        data: {
          status: "ACTIVE",
          isEnabled: true,
          currentActiveVersionId: activeVersion.id,
        },
      });

      return { policy: updatedPolicy, activeVersion };
    });

    await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "POLICY_ACTIVATED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "POLICY",
      resourceId: result.policy.id,
      payload: {
        activeVersionId: result.activeVersion.id,
        versionNumber: result.activeVersion.versionNumber,
        documentHash: result.activeVersion.documentHash,
      },
    });

    return {
      policy: result.policy,
      activeVersion: {
        ...result.activeVersion,
        documentJson: result.activeVersion.documentJson as unknown as PolicyDocument,
      },
    };
  }

  async archivePolicy(actor: AuthenticatedHuman, policyId: string): Promise<PolicySummary> {
    assertPermission(actor.role, "policy:publish");

    const archived = await this.db.$transaction(async (tx) => {
      const policy = await tx.policy.findFirst({
        where: { id: policyId, organizationId: actor.organizationId },
      });
      if (!policy) {
        throw new NotFoundError("Policy not found");
      }

      await tx.policyVersion.updateMany({
        where: { policyId: policy.id, organizationId: actor.organizationId },
        data: { isActive: false },
      });

      return tx.policy.update({
        where: { id: policy.id },
        data: {
          status: "ARCHIVED",
          isEnabled: false,
          currentActiveVersionId: null,
        },
      });
    });

    await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "POLICY_ARCHIVED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "POLICY",
      resourceId: archived.id,
      payload: { policySlug: archived.slug },
    });

    return archived;
  }

  /**
   * Evaluates a proposed agent action deterministically against active published policies
   * in the actor's organization, computes advisory risk metadata, persists evaluation
   * evidence, and appends a tamper-evident audit event.
   */
  async evaluatePolicy(
    actor:
      | { kind: "human"; human: AuthenticatedHuman }
      | { kind: "agent"; agent: AuthenticatedAgent },
    rawInput: EvaluatePolicyRequest
  ): Promise<{
    evaluationId: string;
    evaluation: PolicyEvaluationOutput;
    risk: RiskAssessmentResult;
    auditEvent: { id: string; sequenceNumber: number; eventHash: string };
  }> {
    const input = EvaluatePolicyRequestSchema.parse(rawInput);

    let organizationId: string;
    let auditActorType: "USER" | "AGENT";
    let auditActorId: string;

    if (actor.kind === "human") {
      assertPermission(actor.human.role, "policy:read");
      organizationId = actor.human.organizationId;
      auditActorType = "USER";
      auditActorId = actor.human.userId;
    } else {
      if (actor.agent.agentId !== input.agentId) {
        throw new ForbiddenError(
          "Agent may only evaluate actions for its own identity",
          "AGENT_IDENTITY_MISMATCH"
        );
      }
      organizationId = actor.agent.organizationId;
      auditActorType = "AGENT";
      auditActorId = actor.agent.agentId;
    }

    // Tenant-scoped agent lookup (prevents cross-tenant agent evaluation)
    const agent = await this.db.agent.findFirst({
      where: { id: input.agentId, organizationId },
    });
    if (!agent) {
      throw new NotFoundError("Agent not found in organization");
    }

    // Optional tool lookup for category & advisory risk sensitivity factors
    const tool = await this.db.tool.findUnique({
      where: { organizationId_slug: { organizationId, slug: input.toolSlug } },
    });

    // Compute advisory risk score (separated from deterministic authorization)
    const rawAmount =
      typeof input.parameters.amount === "number" && Number.isFinite(input.parameters.amount)
        ? input.parameters.amount
        : 0;
    const financialSignal = Math.min(1, Math.max(0, rawAmount / 25_000));
    const risk = calculateRiskScore({
      financialImpact: financialSignal,
      permissionSensitivity: tool?.permissionSensitivity ?? 0.5,
      dataSensitivity: tool?.dataSensitivity ?? 0.5,
      reversibility: tool?.reversibilityRisk ?? 0.5,
      behaviouralAnomaly: 0,
    });

    // Load active, published policies scoped strictly to organizationId
    if (input.policyId) {
      const targetPolicy = await this.db.policy.findFirst({
        where: { id: input.policyId, organizationId },
      });
      if (!targetPolicy) {
        throw new NotFoundError("Policy not found in organization");
      }
    }

    const activePolicies = await this.db.policy.findMany({
      where: {
        organizationId,
        status: "ACTIVE",
        isEnabled: true,
        ...(input.policyId ? { id: input.policyId } : {}),
      },
      include: {
        versions: {
          where: {
            organizationId,
            status: "PUBLISHED",
            isActive: true,
          },
        },
      },
    });

    const versionedPolicies: VersionedPolicy[] = activePolicies.flatMap((pol) =>
      pol.versions.map((ver) => ({
        policyId: pol.id,
        policyStatus: pol.status,
        policyVersionId: ver.id,
        versionNumber: ver.versionNumber,
        versionStatus: ver.status,
        isActive: ver.isActive,
        document: ver.documentJson as unknown as PolicyDocument,
      }))
    );

    const evaluation = evaluatePolicies(versionedPolicies, {
      organizationId,
      agentId: agent.id,
      agentRoles: agent.roles,
      toolSlug: input.toolSlug,
      toolCategory: tool?.category,
      action: input.action,
      resource: input.resource,
      parameters: input.parameters,
      context: input.context,
      riskScore: risk.score,
    });

    const evaluatedVersionIds = versionedPolicies.map((vp) => vp.policyVersionId);

    const persisted = await this.db.evaluation.create({
      data: {
        organizationId,
        agentId: agent.id,
        toolSlug: input.toolSlug,
        actionName: input.action ?? null,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        policyVersionNumber: evaluation.policyVersionNumber,
        decision: evaluation.decision,
        reason: evaluation.explanation,
        defaultDenied: evaluation.defaultDenied,
        contextHash: evaluation.contextHash,
        matchedRulesJson: evaluation.matchedRules as unknown as Prisma.InputJsonValue,
        traceJson: evaluation.trace as unknown as Prisma.InputJsonValue,
        policyVersionIds: evaluatedVersionIds,
        riskScore: risk.score,
        riskLevel: risk.level,
      },
    });

    const auditEvent = await appendAuditEvent(this.db, {
      organizationId,
      eventType: "POLICY_EVALUATED",
      actorType: auditActorType,
      actorId: auditActorId,
      resourceType: "EVALUATION",
      resourceId: persisted.id,
      payload: {
        agentId: agent.id,
        toolSlug: input.toolSlug,
        action: input.action ?? null,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        policyVersionNumber: evaluation.policyVersionNumber,
        matchedRuleIds: evaluation.matchedRuleIds,
        decision: evaluation.decision,
        precedenceApplied: evaluation.precedenceApplied,
        contextHash: evaluation.contextHash,
        riskScore: risk.score,
        riskLevel: risk.level,
        evaluatedAt: evaluation.evaluatedAt,
      },
    });

    return {
      evaluationId: persisted.id,
      evaluation,
      risk,
      auditEvent,
    };
  }

  async getEvaluation(
    actor: AuthenticatedHuman,
    evaluationId: string
  ): Promise<EvaluationEvidenceRecord> {
    assertPermission(actor.role, "policy:read");
    const evaluation = await this.db.evaluation.findFirst({
      where: { id: evaluationId, organizationId: actor.organizationId },
    });
    if (!evaluation) {
      throw new NotFoundError("Evaluation not found");
    }
    return evaluation;
  }
}
