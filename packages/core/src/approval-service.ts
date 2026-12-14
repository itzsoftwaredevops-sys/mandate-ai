import type { Prisma, PrismaClient } from "@prisma/client";
import {
  ApproveActionRequestSchema,
  CancelApprovalRequestSchema,
  hashCanonicalPayload,
  ListApprovalsQuerySchema,
  RejectActionRequestSchema,
  type ApproveActionRequest,
  type CancelApprovalRequest,
  type ListApprovalsQuery,
  type RejectActionRequest,
} from "@mandate/shared-types";
import { appendAuditEvent } from "./audit-writer";
import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import type { AuthenticatedHuman } from "./identity-service";
import { assertPermission } from "./rbac";
import { defaultSandboxToolRegistry, type SandboxToolRegistry } from "./sandbox-tools";

export interface ApprovalView {
  id: string;
  organizationId: string;
  actionRequestId: string;
  agentId: string;
  agentName?: string;
  agentSlug?: string;
  toolSlug: string;
  actionName: string;
  payloadHash: string;
  policyId: string | null;
  policyVersionId: string | null;
  riskAssessmentId: string | null;
  riskScore: number | null;
  riskLevel: string | null;
  actionSummary: string;
  requestedById: string | null;
  status: string;
  effectiveStatus: string;
  reason: string;
  decidedById: string | null;
  decidedByName?: string | null;
  decisionNote: string | null;
  decisionEvidenceHash: string | null;
  decidedAt: Date | null;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
  actionStatus?: string;
  executionStatus?: string | null;
}

export class ApprovalService {
  private readonly registry: SandboxToolRegistry;

  constructor(
    private readonly db: PrismaClient,
    registry?: SandboxToolRegistry
  ) {
    this.registry = registry ?? defaultSandboxToolRegistry;
  }

  private computeEffectiveStatus(status: string, expiresAt: Date, nowMs: number): string {
    if ((status === "PENDING" || status === "APPROVED") && expiresAt.getTime() <= nowMs) {
      return "EXPIRED";
    }
    return status;
  }

  async listApprovals(
    actor: AuthenticatedHuman,
    rawQuery: Partial<ListApprovalsQuery> = {},
    nowMs: number = Date.now()
  ): Promise<{
    approvals: ApprovalView[];
    total: number;
    pendingCount: number;
    limit: number;
    offset: number;
  }> {
    assertPermission(actor.role, "approval:read");
    const query = ListApprovalsQuerySchema.parse(rawQuery);
    const now = new Date(nowMs);

    const where: Prisma.ApprovalRequestWhereInput = {
      organizationId: actor.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.agentId ? { agentId: query.agentId } : {}),
      ...(query.toolSlug ? { toolSlug: query.toolSlug } : {}),
      ...(query.requestedById ? { requestedById: query.requestedById } : {}),
      ...(query.createdAfter || query.createdBefore
        ? {
            createdAt: {
              ...(query.createdAfter ? { gte: new Date(query.createdAfter) } : {}),
              ...(query.createdBefore ? { lte: new Date(query.createdBefore) } : {}),
            },
          }
        : {}),
      ...(query.expiresBefore ? { expiresAt: { lte: new Date(query.expiresBefore) } } : {}),
    };

    const [rows, total, pendingCount] = await Promise.all([
      this.db.approvalRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: query.limit,
        skip: query.offset,
        include: {
          agent: { select: { name: true, slug: true } },
          decidedBy: { select: { name: true } },
          actionRequest: {
            select: {
              status: true,
              executionRecords: {
                orderBy: { executedAt: "desc" },
                take: 1,
                select: { status: true },
              },
            },
          },
        },
      }),
      this.db.approvalRequest.count({ where }),
      this.db.approvalRequest.count({
        where: {
          organizationId: actor.organizationId,
          status: "PENDING",
          expiresAt: { gt: now },
        },
      }),
    ]);

    return {
      approvals: rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        actionRequestId: r.actionRequestId,
        agentId: r.agentId,
        agentName: r.agent.name,
        agentSlug: r.agent.slug,
        toolSlug: r.toolSlug,
        actionName: r.actionName,
        payloadHash: r.payloadHash,
        policyId: r.policyId,
        policyVersionId: r.policyVersionId,
        riskAssessmentId: r.riskAssessmentId,
        riskScore: r.riskScore,
        riskLevel: r.riskLevel,
        actionSummary: r.actionSummary,
        requestedById: r.requestedById,
        status: r.status,
        effectiveStatus: this.computeEffectiveStatus(r.status, r.expiresAt, nowMs),
        reason: r.reason,
        decidedById: r.decidedById,
        decidedByName: r.decidedBy?.name ?? null,
        decisionNote: r.decisionNote,
        decisionEvidenceHash: r.decisionEvidenceHash,
        decidedAt: r.decidedAt,
        expiresAt: r.expiresAt,
        consumedAt: r.consumedAt,
        createdAt: r.createdAt,
        actionStatus: r.actionRequest.status,
        executionStatus: r.actionRequest.executionRecords[0]?.status ?? null,
      })),
      total,
      pendingCount,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getApproval(
    actor: AuthenticatedHuman,
    approvalId: string,
    nowMs: number = Date.now()
  ): Promise<ApprovalView> {
    assertPermission(actor.role, "approval:read");
    const r = await this.db.approvalRequest.findFirst({
      where: { id: approvalId, organizationId: actor.organizationId },
      include: {
        agent: { select: { name: true, slug: true } },
        decidedBy: { select: { name: true } },
        actionRequest: {
          select: {
            status: true,
            executionRecords: {
              orderBy: { executedAt: "desc" },
              take: 1,
              select: { status: true },
            },
          },
        },
      },
    });
    if (!r) {
      throw new NotFoundError("Approval request not found");
    }

    return {
      id: r.id,
      organizationId: r.organizationId,
      actionRequestId: r.actionRequestId,
      agentId: r.agentId,
      agentName: r.agent.name,
      agentSlug: r.agent.slug,
      toolSlug: r.toolSlug,
      actionName: r.actionName,
      payloadHash: r.payloadHash,
      policyId: r.policyId,
      policyVersionId: r.policyVersionId,
      riskAssessmentId: r.riskAssessmentId,
      riskScore: r.riskScore,
      riskLevel: r.riskLevel,
      actionSummary: r.actionSummary,
      requestedById: r.requestedById,
      status: r.status,
      effectiveStatus: this.computeEffectiveStatus(r.status, r.expiresAt, nowMs),
      reason: r.reason,
      decidedById: r.decidedById,
      decidedByName: r.decidedBy?.name ?? null,
      decisionNote: r.decisionNote,
      decisionEvidenceHash: r.decisionEvidenceHash,
      decidedAt: r.decidedAt,
      expiresAt: r.expiresAt,
      consumedAt: r.consumedAt,
      createdAt: r.createdAt,
      actionStatus: r.actionRequest.status,
      executionStatus: r.actionRequest.executionRecords[0]?.status ?? null,
    };
  }

  /**
   * Atomically approves a PENDING approval request.
   * Never executes the sandbox tool directly; marks the bound ActionRequest eligible
   * for execution through ActionGateway.
   */
  async approveRequest(
    actor: AuthenticatedHuman,
    approvalId: string,
    rawInput: ApproveActionRequest = {},
    nowMs: number = Date.now()
  ) {
    assertPermission(actor.role, "approval:decide");
    const input = ApproveActionRequestSchema.parse(rawInput);
    const now = new Date(nowMs);

    const existing = await this.db.approvalRequest.findFirst({
      where: { id: approvalId, organizationId: actor.organizationId },
      include: {
        agent: true,
        actionRequest: true,
      },
    });

    if (!existing) {
      throw new NotFoundError("Approval request not found");
    }

    if (existing.requestedById && existing.requestedById === actor.userId) {
      throw new ForbiddenError(
        "Self-approval is prohibited by default organizational policy",
        "SELF_APPROVAL_PROHIBITED"
      );
    }

    if (existing.status !== "PENDING") {
      throw new ConflictError(
        `Approval request is already in terminal state '${existing.status}'`,
        "APPROVAL_NOT_PENDING"
      );
    }

    if (existing.expiresAt.getTime() <= nowMs) {
      await this.db.$transaction([
        this.db.approvalRequest.updateMany({
          where: { id: existing.id, organizationId: actor.organizationId, status: "PENDING" },
          data: { status: "EXPIRED" },
        }),
        this.db.actionRequest.updateMany({
          where: { id: existing.actionRequestId, organizationId: actor.organizationId },
          data: { status: "EXPIRED" },
        }),
      ]);
      await appendAuditEvent(this.db, {
        organizationId: actor.organizationId,
        eventType: "APPROVAL_EXPIRED",
        actorType: "USER",
        actorId: actor.userId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: existing.id,
        payload: {
          actionRequestId: existing.actionRequestId,
          agentId: existing.agentId,
          toolSlug: existing.toolSlug,
          payloadHash: existing.payloadHash,
        },
      });
      throw new ConflictError("Approval request has expired", "APPROVAL_EXPIRED");
    }

    if (existing.agent.status !== "ACTIVE") {
      throw new ConflictError("Cannot approve action for a non-active agent", "AGENT_INACTIVE");
    }

    if (!this.registry.has(existing.toolSlug)) {
      throw new ConflictError("Target sandbox tool is no longer registered", "TOOL_UNAVAILABLE");
    }

    const dbTool = await this.db.tool.findUnique({
      where: {
        organizationId_slug: {
          organizationId: actor.organizationId,
          slug: existing.toolSlug,
        },
      },
    });
    if (dbTool && !dbTool.isEnabled) {
      throw new ConflictError("Target tool has been deactivated", "TOOL_DEACTIVATED");
    }

    if (existing.actionRequest.payloadHash !== existing.payloadHash) {
      throw new ConflictError("Action payload hash mismatch", "PAYLOAD_HASH_MISMATCH");
    }

    // Verify full active published policy set has not drifted (catches newly activated DENY policies)
    const currentActiveVersions = await this.db.policyVersion.findMany({
      where: {
        organizationId: actor.organizationId,
        status: "PUBLISHED",
        isActive: true,
        policy: {
          organizationId: actor.organizationId,
          status: "ACTIVE",
          isEnabled: true,
        },
      },
      select: { id: true },
    });
    const currentSet = [...currentActiveVersions.map((v) => v.id)].sort();
    const boundSet = [...existing.policyVersionIds].sort();
    const policySetDrifted =
      currentSet.length !== boundSet.length ||
      currentSet.some((id, idx) => id !== boundSet[idx]);

    if (policySetDrifted) {
      throw new ConflictError(
        "Active policy set changed since request creation; action must be re-evaluated",
        "POLICY_CHANGED_SINCE_REQUEST"
      );
    }

    const decisionEvidenceHash = hashCanonicalPayload({
      approvalId: existing.id,
      organizationId: actor.organizationId,
      actionRequestId: existing.actionRequestId,
      agentId: existing.agentId,
      toolSlug: existing.toolSlug,
      payloadHash: existing.payloadHash,
      policyVersionId: existing.policyVersionId,
      decision: "APPROVED",
      decidedById: actor.userId,
      decidedAtIso: now.toISOString(),
      note: input.note ?? null,
    });

    const updated = await this.db.$transaction(async (tx) => {
      const claim = await tx.approvalRequest.updateMany({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
          status: "PENDING",
          expiresAt: { gt: now },
        },
        data: {
          status: "APPROVED",
          decidedById: actor.userId,
          decisionNote: input.note ?? null,
          decisionEvidenceHash,
          decidedAt: now,
        },
      });

      if (claim.count !== 1) {
        throw new ConflictError(
          "Approval request was already decided or expired concurrently",
          "CONCURRENT_APPROVAL_DECISION"
        );
      }

      const actionUpdate = await tx.actionRequest.updateMany({
        where: {
          id: existing.actionRequestId,
          organizationId: actor.organizationId,
          status: "REQUIRES_APPROVAL",
        },
        data: {
          status: "APPROVED",
        },
      });
      if (actionUpdate.count !== 1) {
        throw new ConflictError(
          "Associated action request is no longer awaiting approval",
          "ACTION_NOT_AWAITING_APPROVAL"
        );
      }

      return tx.approvalRequest.findUniqueOrThrow({ where: { id: existing.id } });
    });

    const audit = await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "APPROVAL_APPROVED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "APPROVAL_REQUEST",
      resourceId: updated.id,
      payload: {
        actionRequestId: updated.actionRequestId,
        agentId: updated.agentId,
        toolSlug: updated.toolSlug,
        payloadHash: updated.payloadHash,
        policyId: updated.policyId,
        policyVersionId: updated.policyVersionId,
        decisionEvidenceHash,
      },
    });

    return { approval: updated, auditEvent: audit };
  }

  async rejectRequest(
    actor: AuthenticatedHuman,
    approvalId: string,
    rawInput: RejectActionRequest,
    nowMs: number = Date.now()
  ) {
    assertPermission(actor.role, "approval:decide");
    const input = RejectActionRequestSchema.parse(rawInput);
    const now = new Date(nowMs);

    const existing = await this.db.approvalRequest.findFirst({
      where: { id: approvalId, organizationId: actor.organizationId },
    });
    if (!existing) {
      throw new NotFoundError("Approval request not found");
    }

    if (existing.status !== "PENDING") {
      throw new ConflictError(
        `Approval request is already in terminal state '${existing.status}'`,
        "APPROVAL_NOT_PENDING"
      );
    }

    if (existing.expiresAt.getTime() <= nowMs) {
      await this.db.approvalRequest.updateMany({
        where: { id: existing.id, organizationId: actor.organizationId, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
      throw new ConflictError("Approval request has expired", "APPROVAL_EXPIRED");
    }

    const decisionEvidenceHash = hashCanonicalPayload({
      approvalId: existing.id,
      organizationId: actor.organizationId,
      actionRequestId: existing.actionRequestId,
      agentId: existing.agentId,
      toolSlug: existing.toolSlug,
      payloadHash: existing.payloadHash,
      decision: "REJECTED",
      decidedById: actor.userId,
      decidedAtIso: now.toISOString(),
      reason: input.reason,
    });

    const updated = await this.db.$transaction(async (tx) => {
      const claim = await tx.approvalRequest.updateMany({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
          status: "PENDING",
          expiresAt: { gt: now },
        },
        data: {
          status: "REJECTED",
          decidedById: actor.userId,
          decisionNote: input.reason,
          decisionEvidenceHash,
          decidedAt: now,
        },
      });
      if (claim.count !== 1) {
        throw new ConflictError(
          "Approval request was already decided concurrently",
          "CONCURRENT_APPROVAL_DECISION"
        );
      }

      await tx.actionRequest.updateMany({
        where: {
          id: existing.actionRequestId,
          organizationId: actor.organizationId,
        },
        data: { status: "REJECTED" },
      });

      return tx.approvalRequest.findUniqueOrThrow({ where: { id: existing.id } });
    });

    const audit = await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "APPROVAL_REJECTED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "APPROVAL_REQUEST",
      resourceId: updated.id,
      payload: {
        actionRequestId: updated.actionRequestId,
        agentId: updated.agentId,
        toolSlug: updated.toolSlug,
        payloadHash: updated.payloadHash,
        decisionEvidenceHash,
      },
    });

    return { approval: updated, auditEvent: audit };
  }

  async cancelRequest(
    actor: AuthenticatedHuman,
    approvalId: string,
    rawInput: CancelApprovalRequest = {},
    nowMs: number = Date.now()
  ) {
    assertPermission(actor.role, "approval:decide");
    const input = CancelApprovalRequestSchema.parse(rawInput);
    const now = new Date(nowMs);

    const existing = await this.db.approvalRequest.findFirst({
      where: { id: approvalId, organizationId: actor.organizationId },
    });
    if (!existing) {
      throw new NotFoundError("Approval request not found");
    }

    if (existing.status !== "PENDING") {
      throw new ConflictError(
        `Approval request is already in state '${existing.status}'`,
        "APPROVAL_NOT_PENDING"
      );
    }

    const updated = await this.db.$transaction(async (tx) => {
      const claim = await tx.approvalRequest.updateMany({
        where: {
          id: existing.id,
          organizationId: actor.organizationId,
          status: "PENDING",
        },
        data: {
          status: "CANCELLED",
          decidedById: actor.userId,
          decisionNote: input.reason ?? "Cancelled by operator",
          decidedAt: now,
        },
      });
      if (claim.count !== 1) {
        throw new ConflictError("Approval request was already updated concurrently");
      }

      await tx.actionRequest.updateMany({
        where: {
          id: existing.actionRequestId,
          organizationId: actor.organizationId,
        },
        data: { status: "DENIED" },
      });

      return tx.approvalRequest.findUniqueOrThrow({ where: { id: existing.id } });
    });

    const audit = await appendAuditEvent(this.db, {
      organizationId: actor.organizationId,
      eventType: "APPROVAL_CANCELLED",
      actorType: "USER",
      actorId: actor.userId,
      resourceType: "APPROVAL_REQUEST",
      resourceId: updated.id,
      payload: {
        actionRequestId: updated.actionRequestId,
        agentId: updated.agentId,
        toolSlug: updated.toolSlug,
        payloadHash: updated.payloadHash,
      },
    });

    return { approval: updated, auditEvent: audit };
  }
}
