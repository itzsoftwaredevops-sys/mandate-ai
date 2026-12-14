import type { Prisma, PrismaClient } from "@prisma/client";
import { classifyRiskBand } from "@mandate/risk-engine";
import {
  DashboardActivityQuerySchema,
  type DashboardActivityQuery,
} from "@mandate/shared-types";
import type { AuthenticatedHuman } from "./identity-service";
import { assertPermission } from "./rbac";

export class DashboardService {
  constructor(private readonly db: PrismaClient) {}

  /**
   * Returns real, organization-scoped operational metrics derived strictly
   * from PostgreSQL records. Never returns hardcoded numbers.
   */
  async getOverview(actor: AuthenticatedHuman) {
    assertPermission(actor.role, "org:read");
    const orgId = actor.organizationId;
    const now = new Date();

    const [
      totalAgents,
      activeAgents,
      suspendedAgents,
      revokedAgents,
      totalActions,
      executedActions,
      deniedActions,
      failedActions,
      pendingApprovalActions,
      pendingApprovals,
      approvedApprovals,
      rejectedApprovals,
      highCriticalRisks,
      activePolicies,
      recentAuditEvents,
      latestCheckpoint,
      recentArenaRuns,
    ] = await Promise.all([
      this.db.agent.count({ where: { organizationId: orgId } }),
      this.db.agent.count({ where: { organizationId: orgId, status: "ACTIVE" } }),
      this.db.agent.count({ where: { organizationId: orgId, status: "SUSPENDED" } }),
      this.db.agent.count({ where: { organizationId: orgId, status: "REVOKED" } }),
      this.db.actionRequest.count({ where: { organizationId: orgId } }),
      this.db.actionRequest.count({ where: { organizationId: orgId, status: "EXECUTED" } }),
      this.db.actionRequest.count({ where: { organizationId: orgId, status: "DENIED" } }),
      this.db.actionRequest.count({ where: { organizationId: orgId, status: "FAILED" } }),
      this.db.actionRequest.count({
        where: { organizationId: orgId, status: "REQUIRES_APPROVAL" },
      }),
      this.db.approvalRequest.count({
        where: { organizationId: orgId, status: "PENDING", expiresAt: { gt: now } },
      }),
      this.db.approvalRequest.count({
        where: { organizationId: orgId, status: { in: ["APPROVED", "CONSUMED"] } },
      }),
      this.db.approvalRequest.count({ where: { organizationId: orgId, status: "REJECTED" } }),
      this.db.riskAssessment.count({
        where: { organizationId: orgId, level: { in: ["HIGH", "CRITICAL"] } },
      }),
      this.db.policy.count({
        where: { organizationId: orgId, status: "ACTIVE", isEnabled: true },
      }),
      this.db.auditEvent.findMany({
        where: { organizationId: orgId },
        orderBy: { sequenceNumber: "desc" },
        take: 10,
        select: {
          id: true,
          sequenceNumber: true,
          eventType: true,
          actorType: true,
          actorId: true,
          resourceType: true,
          resourceId: true,
          eventHash: true,
          createdAt: true,
        },
      }),
      this.db.auditCheckpoint.findFirst({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          fromSequence: true,
          upToSequence: true,
          signingKeyId: true,
          signatureAlgorithm: true,
          createdAt: true,
        },
      }),
      this.db.arenaRun.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          scenarioId: true,
          scenarioTitle: true,
          expectedOutcome: true,
          actualOutcome: true,
          passed: true,
          toolInvocationCount: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      organization: {
        id: actor.organizationId,
        slug: actor.organizationSlug,
        name: actor.organizationName,
      },
      metrics: {
        agents: {
          total: totalAgents,
          active: activeAgents,
          suspended: suspendedAgents,
          revoked: revokedAgents,
        },
        actions: {
          total: totalActions,
          executed: executedActions,
          denied: deniedActions,
          failed: failedActions,
          requiresApproval: pendingApprovalActions,
        },
        approvals: {
          pending: pendingApprovals,
          approved: approvedApprovals,
          rejected: rejectedApprovals,
        },
        security: {
          activePolicies,
          highAndCriticalRiskActions: highCriticalRisks,
        },
      },
      recentAuditEvents,
      latestCheckpoint,
      recentArenaRuns,
    };
  }

  /**
   * Paginated, filterable action activity for an organization.
   */
  async getActivity(
    actor: AuthenticatedHuman,
    rawQuery: Partial<DashboardActivityQuery> = {}
  ) {
    assertPermission(actor.role, "agent:read");
    const query = DashboardActivityQuerySchema.parse(rawQuery);
    const orgId = actor.organizationId;

    const where: Prisma.ActionRequestWhereInput = {
      organizationId: orgId,
      ...(query.decision ? { decision: query.decision } : {}),
      ...(query.status ? { status: query.status as Prisma.EnumActionStatusFilter } : {}),
      ...(query.agentId ? { agentId: query.agentId } : {}),
      ...(query.toolSlug ? { toolSlug: query.toolSlug } : {}),
      ...(query.riskLevel
        ? { riskAssessments: { some: { level: query.riskLevel } } }
        : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            createdAt: {
              ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
              ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.db.actionRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: query.limit,
        skip: query.offset,
        include: {
          agent: { select: { id: true, name: true, slug: true } },
          riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 },
          approvalRequests: { orderBy: { createdAt: "desc" }, take: 1 },
          executionRecords: { orderBy: { executedAt: "desc" }, take: 1 },
        },
      }),
      this.db.actionRequest.count({ where }),
    ]);

    return {
      items: rows.map((r) => {
        const risk = r.riskAssessments[0];
        const approval = r.approvalRequests[0];
        const exec = r.executionRecords[0];
        return {
          id: r.id,
          agentId: r.agentId,
          agentName: r.agent.name,
          agentSlug: r.agent.slug,
          toolSlug: r.toolSlug,
          actionName: r.actionName,
          payloadHash: r.payloadHash,
          status: r.status,
          decision: r.decision,
          decisionReason: r.decisionReason,
          policyId: r.policyId,
          policyVersionId: r.policyVersionId,
          riskScore: risk?.score ?? null,
          riskLevel: risk?.level ?? null,
          riskBand: risk ? classifyRiskBand(risk.score) : null,
          approvalId: approval?.id ?? null,
          approvalStatus: approval?.status ?? null,
          executionStatus: exec?.status ?? null,
          executionSummary: exec?.outputSummary ?? null,
          createdAt: r.createdAt,
        };
      }),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }
}
