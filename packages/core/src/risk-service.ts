import type { PrismaClient } from "@prisma/client";
import { classifyRiskBand } from "@mandate/risk-engine";
import type { AdvisoryExplanationEnvelope, ExplanationTargetType } from "@mandate/shared-types";
import { NotFoundError } from "./errors";
import { GeminiAdvisorService, type SanitizedExplanationContext } from "./gemini-advisor";
import type { AuthenticatedHuman } from "./identity-service";
import { assertPermission } from "./rbac";

export class RiskAndExplanationService {
  private readonly advisor: GeminiAdvisorService;

  constructor(
    private readonly db: PrismaClient,
    advisor?: GeminiAdvisorService
  ) {
    this.advisor = advisor ?? new GeminiAdvisorService();
  }

  async getActionRisk(actor: AuthenticatedHuman, actionId: string) {
    assertPermission(actor.role, "agent:read");
    const action = await this.db.actionRequest.findFirst({
      where: { id: actionId, organizationId: actor.organizationId },
      include: {
        riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!action) {
      throw new NotFoundError("Action request not found");
    }
    const risk = action.riskAssessments[0] ?? null;
    return {
      actionRequestId: action.id,
      organizationId: action.organizationId,
      agentId: action.agentId,
      toolSlug: action.toolSlug,
      policyId: action.policyId,
      policyVersionId: action.policyVersionId,
      deterministicDecision: action.decision,
      risk: risk
        ? {
            id: risk.id,
            score: risk.score,
            level: risk.level,
            band: classifyRiskBand(risk.score),
            weights: risk.weightsJson,
            breakdown: risk.breakdownJson,
            createdAt: risk.createdAt,
            authoritativeForAuthorization: false,
          }
        : null,
    };
  }

  async getOrganizationRiskSummary(actor: AuthenticatedHuman) {
    assertPermission(actor.role, "agent:read");
    const assessments = await this.db.riskAssessment.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { score: true, level: true, createdAt: true },
    });

    const total = assessments.length;
    const avgScore =
      total > 0 ? Math.round(assessments.reduce((s, a) => s + a.score, 0) / total) : 0;
    const byBand = { LOW: 0, MODERATE: 0, HIGH: 0, CRITICAL: 0 };
    for (const a of assessments) {
      byBand[classifyRiskBand(a.score)] += 1;
    }

    return {
      organizationId: actor.organizationId,
      totalAssessments: total,
      averageScore: avgScore,
      byBand,
      authoritativeForAuthorization: false,
    };
  }

  async explainTarget(
    actor: AuthenticatedHuman,
    targetType: ExplanationTargetType,
    targetId: string,
    optIn = true
  ): Promise<{
    targetType: ExplanationTargetType;
    targetId: string;
    deterministicSummary: Record<string, unknown>;
    advisory: AdvisoryExplanationEnvelope;
  }> {
    assertPermission(actor.role, "policy:read");

    let ctx: SanitizedExplanationContext;
    let deterministicSummary: Record<string, unknown>;

    if (targetType === "ACTION") {
      const action = await this.db.actionRequest.findFirst({
        where: { id: targetId, organizationId: actor.organizationId },
        include: {
          evaluations: { orderBy: { createdAt: "desc" }, take: 1 },
          riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 },
          approvalRequests: { orderBy: { createdAt: "desc" }, take: 1 },
          executionRecords: { orderBy: { executedAt: "desc" }, take: 1 },
        },
      });
      if (!action) throw new NotFoundError("Action request not found");

      const ev = action.evaluations[0];
      const risk = action.riskAssessments[0];
      const apr = action.approvalRequests[0];
      const exec = action.executionRecords[0];

      const matchedRules = Array.isArray(ev?.matchedRulesJson)
        ? (ev.matchedRulesJson as Array<{ ruleId?: string }>)
            .map((r) => r.ruleId)
            .filter((id): id is string => Boolean(id))
        : [];

      deterministicSummary = {
        actionRequestId: action.id,
        status: action.status,
        decision: action.decision,
        decisionReason: action.decisionReason,
        policyId: action.policyId,
        policyVersionId: action.policyVersionId,
        riskScore: risk?.score ?? null,
        riskLevel: risk?.level ?? null,
        approvalStatus: apr?.status ?? null,
        executionStatus: exec?.status ?? null,
      };

      ctx = {
        organizationId: actor.organizationId,
        targetType: "ACTION",
        decision: action.decision,
        decisionReason: action.decisionReason,
        policyId: action.policyId,
        policyVersionId: action.policyVersionId,
        matchedRuleIds: matchedRules,
        toolSlug: action.toolSlug,
        actionName: action.actionName,
        actionSummary: apr?.actionSummary ?? `${action.toolSlug}.${action.actionName}`,
        riskScore: risk?.score ?? null,
        riskLevel: risk?.level ?? null,
        riskBreakdown: Array.isArray(risk?.breakdownJson)
          ? (risk.breakdownJson as SanitizedExplanationContext["riskBreakdown"])
          : undefined,
        approvalStatus: apr?.status ?? null,
        executionStatus: exec?.status ?? null,
        errorCode: exec?.errorCode ?? null,
      };
    } else if (targetType === "APPROVAL") {
      const apr = await this.db.approvalRequest.findFirst({
        where: { id: targetId, organizationId: actor.organizationId },
      });
      if (!apr) throw new NotFoundError("Approval request not found");

      deterministicSummary = {
        approvalId: apr.id,
        status: apr.status,
        toolSlug: apr.toolSlug,
        actionName: apr.actionName,
        policyId: apr.policyId,
        policyVersionId: apr.policyVersionId,
        riskScore: apr.riskScore,
        riskLevel: apr.riskLevel,
      };

      ctx = {
        organizationId: actor.organizationId,
        targetType: "APPROVAL",
        decision: "REQUIRE_APPROVAL",
        decisionReason: apr.reason,
        policyId: apr.policyId,
        policyVersionId: apr.policyVersionId,
        toolSlug: apr.toolSlug,
        actionName: apr.actionName,
        actionSummary: apr.actionSummary,
        riskScore: apr.riskScore,
        riskLevel: apr.riskLevel,
        approvalStatus: apr.status,
      };
    } else if (targetType === "EVALUATION") {
      const ev = await this.db.evaluation.findFirst({
        where: { id: targetId, organizationId: actor.organizationId },
      });
      if (!ev) throw new NotFoundError("Evaluation not found");

      const matchedRules = Array.isArray(ev.matchedRulesJson)
        ? (ev.matchedRulesJson as Array<{ ruleId?: string }>)
            .map((r) => r.ruleId)
            .filter((id): id is string => Boolean(id))
        : [];

      deterministicSummary = {
        evaluationId: ev.id,
        decision: ev.decision,
        reason: ev.reason,
        policyId: ev.policyId,
        policyVersionId: ev.policyVersionId,
        riskScore: ev.riskScore,
        riskLevel: ev.riskLevel,
      };

      ctx = {
        organizationId: actor.organizationId,
        targetType: "EVALUATION",
        decision: ev.decision,
        decisionReason: ev.reason,
        policyId: ev.policyId,
        policyVersionId: ev.policyVersionId,
        matchedRuleIds: matchedRules,
        toolSlug: ev.toolSlug,
        actionName: ev.actionName,
        riskScore: ev.riskScore,
        riskLevel: ev.riskLevel,
      };
    } else {
      const cp = await this.db.auditCheckpoint.findFirst({
        where: { id: targetId, organizationId: actor.organizationId },
      });
      if (!cp) throw new NotFoundError("Audit checkpoint not found");

      deterministicSummary = {
        checkpointId: cp.id,
        fromSequence: cp.fromSequence,
        upToSequence: cp.upToSequence,
        signingKeyId: cp.signingKeyId,
        signatureAlgorithm: cp.signatureAlgorithm,
      };

      ctx = {
        organizationId: actor.organizationId,
        targetType: "AUDIT_VERIFICATION",
        actionSummary: `Audit checkpoint seq ${cp.fromSequence}..${cp.upToSequence} signed by ${cp.signingKeyId}`,
      };
    }

    const advisory = await this.advisor.explain(ctx, { optIn });
    return {
      targetType,
      targetId,
      deterministicSummary,
      advisory,
    };
  }
}
