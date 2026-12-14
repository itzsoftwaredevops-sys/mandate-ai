import type { Prisma, PrismaClient } from "@prisma/client";
import {
  evaluatePolicies,
  type PolicyDocument,
  type PolicyEvaluationOutput,
  type VersionedPolicy,
} from "@mandate/policy-engine";
import { calculateRiskScore, type RiskAssessmentResult } from "@mandate/risk-engine";
import {
  GatewayActionRequestSchema,
  GatewayEvaluateActionRequestSchema,
  hashCanonicalPayload,
  validateSafeJsonPayload,
  type GatewayActionLifecycleStatus,
  type GatewayActionRequest,
  type GatewayEvaluateActionRequest,
} from "@mandate/shared-types";
import { appendAuditEvent } from "./audit-writer";
import { ConflictError, ForbiddenError, MandateError, NotFoundError, ValidationError } from "./errors";
import type { AuthenticatedAgent, AuthenticatedHuman } from "./identity-service";
import { assertPermission } from "./rbac";
import {
  defaultSandboxToolRegistry,
  type SandboxToolDefinition,
  type SandboxToolRegistry,
} from "./sandbox-tools";

const LEGAL_TRANSITIONS: Record<GatewayActionLifecycleStatus, ReadonlySet<GatewayActionLifecycleStatus>> = {
  RECEIVED: new Set(["VALIDATING", "DENIED", "FAILED"]),
  VALIDATING: new Set(["EVALUATING", "DENIED", "FAILED"]),
  EVALUATING: new Set(["DENIED", "REQUIRES_APPROVAL", "EXECUTING", "FAILED"]),
  DENIED: new Set(),
  REQUIRES_APPROVAL: new Set(),
  EXECUTING: new Set(["EXECUTED", "FAILED"]),
  EXECUTED: new Set(),
  FAILED: new Set(),
};

export interface NormalizedAction {
  toolSlug: string;
  action: string;
  input: Record<string, unknown>;
  idempotencyKey?: string;
  correlationId?: string;
  resource?: string;
  context?: Record<string, unknown>;
  payloadHash: string;
}

export interface GatewayExecutionSummary {
  id: string;
  status: "SUCCEEDED" | "FAILED" | "BLOCKED";
  sandboxTool: string;
  output?: Record<string, unknown> | null;
  outputSummary?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt: Date;
  completedAt: Date | null;
  durationMs: number;
}

export interface GatewayActionResponse {
  actionRequestId: string;
  status: string;
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  decisionReason: string;
  policyId: string | null;
  policyVersionId: string | null;
  approvalId: string | null;
  payloadHash: string;
  idempotentReplay: boolean;
  riskScore: number;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  executed: boolean;
  execution: GatewayExecutionSummary | null;
  auditEventHash: string;
}

export interface ActionGatewayOptions {
  registry?: SandboxToolRegistry;
  policyEvaluator?: typeof evaluatePolicies;
  approvalTtlMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Sandbox tool execution timed out after ${timeoutMs}ms`);
      err.name = "SandboxTimeoutError";
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class ActionGateway {
  private readonly registry: SandboxToolRegistry;
  private readonly evaluator: typeof evaluatePolicies;
  private readonly approvalTtlMs: number;
  private readonly agentRateWindow = new Map<string, number[]>();

  constructor(
    private readonly db: PrismaClient,
    options: ActionGatewayOptions = {}
  ) {
    this.registry = options.registry ?? defaultSandboxToolRegistry;
    this.evaluator = options.policyEvaluator ?? evaluatePolicies;
    this.approvalTtlMs = options.approvalTtlMs ?? 15 * 60 * 1000;
  }

  private async enforceAgentRateLimit(
    agent: AuthenticatedAgent,
    toolSlug: string,
    nowMs: number
  ): Promise<void> {
    const key = `${agent.organizationId}:${agent.agentId}`;
    const cutoff = nowMs - 60_000;
    const recent = (this.agentRateWindow.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= agent.rateLimitPerMinute) {
      this.agentRateWindow.set(key, recent);
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_RATE_LIMITED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "AGENT",
        resourceId: agent.agentId,
        payload: {
          toolSlug,
          rateLimitPerMinute: agent.rateLimitPerMinute,
          observedInWindow: recent.length,
        },
      });
      throw new MandateError(
        429,
        "AGENT_RATE_LIMITED",
        `Agent rate limit exceeded (${agent.rateLimitPerMinute} requests/min)`
      );
    }
    recent.push(nowMs);
    this.agentRateWindow.set(key, recent);
  }

  validateActionRequest(raw: unknown): GatewayActionRequest {
    const safety = validateSafeJsonPayload(raw);
    if (!safety.valid) {
      throw new ValidationError("Unsafe or invalid action payload", { errors: safety.errors });
    }
    const parsed = GatewayActionRequestSchema.parse(raw);
    const inputSafety = validateSafeJsonPayload(parsed.input);
    if (!inputSafety.valid) {
      throw new ValidationError("Unsafe tool input payload", { errors: inputSafety.errors });
    }
    return parsed;
  }

  validateEvaluateRequest(raw: unknown): GatewayEvaluateActionRequest {
    const safety = validateSafeJsonPayload(raw);
    if (!safety.valid) {
      throw new ValidationError("Unsafe or invalid action payload", { errors: safety.errors });
    }
    const parsed = GatewayEvaluateActionRequestSchema.parse(raw);
    const inputSafety = validateSafeJsonPayload(parsed.input);
    if (!inputSafety.valid) {
      throw new ValidationError("Unsafe tool input payload", { errors: inputSafety.errors });
    }
    return parsed;
  }

  normalizeAction(input: {
    toolSlug: string;
    action: string;
    input: Record<string, unknown>;
    idempotencyKey?: string;
    correlationId?: string;
    resource?: string;
    context?: Record<string, unknown>;
  }): NormalizedAction {
    const payloadHash = hashCanonicalPayload({
      toolSlug: input.toolSlug,
      action: input.action,
      resource: input.resource ?? null,
      input: input.input,
    });
    return {
      toolSlug: input.toolSlug,
      action: input.action,
      input: input.input,
      idempotencyKey: input.idempotencyKey,
      correlationId: input.correlationId,
      resource: input.resource,
      context: input.context,
      payloadHash,
    };
  }

  resolveRegisteredTool(toolSlug: string): SandboxToolDefinition {
    const tool = this.registry.get(toolSlug);
    if (!tool) {
      throw new NotFoundError(`Unknown or unregistered sandbox tool '${toolSlug}'`, "UNKNOWN_TOOL");
    }
    return tool;
  }

  private async transitionStatus(
    organizationId: string,
    actionRequestId: string,
    from: GatewayActionLifecycleStatus,
    to: GatewayActionLifecycleStatus,
    extra: Prisma.ActionRequestUpdateManyMutationInput = {}
  ): Promise<boolean> {
    if (!LEGAL_TRANSITIONS[from].has(to)) {
      throw new Error(`Illegal ActionRequest state transition: ${from} -> ${to}`);
    }
    const res = await this.db.actionRequest.updateMany({
      where: {
        id: actionRequestId,
        organizationId,
        status: from,
      },
      data: {
        status: to,
        ...extra,
      },
    });
    return res.count === 1;
  }

  private async evaluateActionPolicy(
    agent: AuthenticatedAgent,
    normalized: NormalizedAction,
    toolDef: SandboxToolDefinition | null
  ): Promise<{
    evaluation: PolicyEvaluationOutput;
    risk: RiskAssessmentResult;
    evaluatedVersionIds: string[];
    evaluationFailed: boolean;
  }> {
    const rawAmount =
      typeof normalized.input.amount === "number" && Number.isFinite(normalized.input.amount)
        ? normalized.input.amount
        : 0;
    const financialSignal = Math.min(1, Math.max(0, rawAmount / 25_000));

    const risk = calculateRiskScore({
      financialImpact: financialSignal,
      permissionSensitivity: toolDef?.permissionSensitivity ?? 0.7,
      dataSensitivity: toolDef?.dataSensitivity ?? 0.6,
      reversibility: toolDef?.reversibilityRisk ?? 0.7,
      behaviouralAnomaly: 0,
    });

    try {
      const activePolicies = await this.db.policy.findMany({
        where: {
          organizationId: agent.organizationId,
          status: "ACTIVE",
          isEnabled: true,
        },
        include: {
          versions: {
            where: {
              organizationId: agent.organizationId,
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

      const evaluatedVersionIds = versionedPolicies.map((vp) => vp.policyVersionId);
      const evaluation = this.evaluator(versionedPolicies, {
        organizationId: agent.organizationId,
        agentId: agent.agentId,
        agentRoles: agent.roles,
        toolSlug: normalized.toolSlug,
        toolCategory: toolDef?.category,
        action: normalized.action,
        resource: normalized.resource,
        parameters: normalized.input,
        context: normalized.context,
        riskScore: risk.score,
      });

      return { evaluation, risk, evaluatedVersionIds, evaluationFailed: false };
    } catch {
      // Fail closed on any policy evaluation exception. Never authorize on error.
      const failClosedReason = "Denied (fail-closed): policy evaluation error occurred.";
      return {
        evaluationFailed: true,
        evaluatedVersionIds: [],
        risk,
        evaluation: {
          decision: "DENY",
          policyId: null,
          policyVersionId: null,
          policyVersionNumber: null,
          matchedRuleIds: [],
          matchedRules: [],
          winningRule: null,
          explanation: failClosedReason,
          reason: failClosedReason,
          defaultDenied: true,
          evaluatedAt: new Date().toISOString(),
          precedenceApplied: "DEFAULT_DENY",
          contextHash: normalized.payloadHash,
          trace: [],
        },
      };
    }
  }

  /**
   * Dry-run action evaluation for an authenticated agent (POST /api/v1/actions/evaluate).
   * Never executes any sandbox tool.
   */
  async evaluateOnly(
    agent: AuthenticatedAgent,
    rawInput: unknown
  ): Promise<{
    evaluationId: string;
    toolRegistered: boolean;
    payloadHash: string;
    evaluation: PolicyEvaluationOutput;
    risk: RiskAssessmentResult;
    auditEventHash: string;
  }> {
    const validated = this.validateEvaluateRequest(rawInput);
    const normalized = this.normalizeAction(validated);
    const toolDef = this.registry.get(normalized.toolSlug) ?? null;

    if (toolDef) {
      const inputCheck = toolDef.inputSchema.safeParse(normalized.input);
      if (!inputCheck.success) {
        throw new ValidationError("Tool input validation failed", {
          issues: inputCheck.error.flatten().fieldErrors,
        });
      }
    }

    const { evaluation, risk, evaluatedVersionIds } = await this.evaluateActionPolicy(
      agent,
      normalized,
      toolDef
    );

    const persisted = await this.db.evaluation.create({
      data: {
        organizationId: agent.organizationId,
        agentId: agent.agentId,
        toolSlug: normalized.toolSlug,
        actionName: normalized.action,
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

    const audit = await appendAuditEvent(this.db, {
      organizationId: agent.organizationId,
      eventType: "ACTION_EVALUATED",
      actorType: "AGENT",
      actorId: agent.agentId,
      resourceType: "EVALUATION",
      resourceId: persisted.id,
      payload: {
        toolSlug: normalized.toolSlug,
        action: normalized.action,
        payloadHash: normalized.payloadHash,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        decision: evaluation.decision,
        riskScore: risk.score,
      },
    });

    return {
      evaluationId: persisted.id,
      toolRegistered: toolDef !== null,
      payloadHash: normalized.payloadHash,
      evaluation,
      risk,
      auditEventHash: audit.eventHash,
    };
  }

  private async buildReplayResponse(
    organizationId: string,
    agentId: string,
    idempotencyKey: string,
    expectedPayloadHash: string
  ): Promise<GatewayActionResponse> {
    // Wait briefly if a concurrent winner is mid-flight so the duplicate caller gets the final state.
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const existing = await this.db.actionRequest.findUnique({
        where: {
          organizationId_agentId_idempotencyKey: {
            organizationId,
            agentId,
            idempotencyKey,
          },
        },
        include: {
          evaluations: { orderBy: { createdAt: "desc" }, take: 1 },
          riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 },
          executionRecords: { orderBy: { executedAt: "desc" }, take: 1 },
          approvalRequests: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      });

      if (!existing) {
        throw new ConflictError("Concurrent idempotent request could not be resolved");
      }

      if (existing.payloadHash !== expectedPayloadHash) {
        await appendAuditEvent(this.db, {
          organizationId,
          eventType: "ACTION_IDEMPOTENCY_CONFLICT",
          actorType: "AGENT",
          actorId: agentId,
          resourceType: "ACTION_REQUEST",
          resourceId: existing.id,
          payload: {
            toolSlug: existing.toolSlug,
            existingPayloadHash: existing.payloadHash,
            attemptedPayloadHash: expectedPayloadHash,
          },
        });
        throw new ConflictError(
          "Idempotency key was already used with a different action payload",
          "IDEMPOTENCY_PAYLOAD_MISMATCH"
        );
      }

      const terminal =
        existing.status === "DENIED" ||
        existing.status === "REQUIRES_APPROVAL" ||
        existing.status === "APPROVED" ||
        existing.status === "REJECTED" ||
        existing.status === "EXPIRED" ||
        existing.status === "EXECUTED" ||
        existing.status === "FAILED";

      if (terminal) {
        const evalRec = existing.evaluations[0];
        const riskRec = existing.riskAssessments[0];
        const execRec = existing.executionRecords[0];
        const latestAudit = await this.db.auditEvent.findFirst({
          where: { organizationId, resourceId: existing.id },
          orderBy: { sequenceNumber: "desc" },
          select: { eventHash: true },
        });

        return {
          actionRequestId: existing.id,
          status: existing.status,
          decision: existing.decision ?? evalRec?.decision ?? "DENY",
          decisionReason: existing.decisionReason ?? evalRec?.reason ?? "Idempotent replay",
          policyId: existing.policyId ?? evalRec?.policyId ?? null,
          policyVersionId: existing.policyVersionId ?? evalRec?.policyVersionId ?? null,
          approvalId: existing.approvalRequests[0]?.id ?? null,
          payloadHash: existing.payloadHash,
          idempotentReplay: true,
          riskScore: riskRec?.score ?? evalRec?.riskScore ?? 0,
          riskLevel: riskRec?.level ?? evalRec?.riskLevel ?? "LOW",
          executed: existing.status === "EXECUTED",
          execution: execRec
            ? {
                id: execRec.id,
                status: execRec.status,
                sandboxTool: execRec.sandboxTool,
                output: (execRec.outputJson as Record<string, unknown> | null) ?? null,
                outputSummary: execRec.outputSummary,
                errorCode: execRec.errorCode,
                errorMessage: execRec.errorMessage,
                startedAt: execRec.startedAt,
                completedAt: execRec.completedAt,
                durationMs: execRec.durationMs,
              }
            : null,
          auditEventHash: latestAudit?.eventHash ?? "",
        };
      }

      await sleep(50);
    }

    throw new ConflictError(
      "An identical action request is currently being processed",
      "ACTION_IN_PROGRESS"
    );
  }

  /**
   * Executes a previously approved action strictly through the ActionGateway.
   * Verifies tenant, agent, tool, canonical payload hash, expiry, active agent/tool,
   * active policy version, and atomically consumes the approval (single-use).
   */
  private async executeWithApproval(
    agent: AuthenticatedAgent,
    approvalId: string,
    normalized: NormalizedAction,
    toolDef: SandboxToolDefinition,
    validatedToolInput: unknown,
    nowMs: number = Date.now()
  ): Promise<GatewayActionResponse> {
    const now = new Date(nowMs);
    const approval = await this.db.approvalRequest.findFirst({
      where: { id: approvalId, organizationId: agent.organizationId },
      include: {
        actionRequest: true,
        agent: true,
      },
    });

    if (!approval) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approvalId,
        payload: { reason: "APPROVAL_NOT_FOUND", toolSlug: normalized.toolSlug },
      });
      throw new ForbiddenError("Approval request not found in organization", "INVALID_APPROVAL");
    }

    if (approval.agentId !== agent.agentId) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: { reason: "APPROVAL_AGENT_MISMATCH", boundAgentId: approval.agentId },
      });
      throw new ForbiddenError(
        "Approval is bound to a different agent",
        "APPROVAL_AGENT_MISMATCH"
      );
    }

    if (approval.toolSlug !== normalized.toolSlug) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: {
          reason: "APPROVAL_TOOL_MISMATCH",
          boundTool: approval.toolSlug,
          attemptedTool: normalized.toolSlug,
        },
      });
      throw new ForbiddenError("Approval is bound to a different tool", "APPROVAL_TOOL_MISMATCH");
    }

    if (approval.payloadHash !== normalized.payloadHash) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: {
          reason: "APPROVAL_PAYLOAD_MISMATCH",
          approvedPayloadHash: approval.payloadHash,
          attemptedPayloadHash: normalized.payloadHash,
        },
      });
      throw new ConflictError(
        "Action payload does not match the approved canonical payload hash",
        "APPROVAL_PAYLOAD_MISMATCH"
      );
    }

    if (approval.status === "CONSUMED") {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_REPLAY_ATTEMPT",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: {
          actionRequestId: approval.actionRequestId,
          toolSlug: approval.toolSlug,
          payloadHash: approval.payloadHash,
        },
      });
      throw new ConflictError("Approval has already been consumed", "APPROVAL_ALREADY_CONSUMED");
    }

    if (approval.status !== "APPROVED") {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: { reason: "APPROVAL_NOT_APPROVED", status: approval.status },
      });
      throw new ForbiddenError(
        `Approval cannot authorize execution in state '${approval.status}'`,
        "APPROVAL_NOT_APPROVED"
      );
    }

    if (approval.expiresAt.getTime() <= nowMs) {
      await this.db.$transaction([
        this.db.approvalRequest.updateMany({
          where: { id: approval.id, organizationId: agent.organizationId, status: "APPROVED" },
          data: { status: "EXPIRED" },
        }),
        this.db.actionRequest.updateMany({
          where: { id: approval.actionRequestId, organizationId: agent.organizationId },
          data: { status: "EXPIRED" },
        }),
      ]);
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_EXPIRED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: {
          actionRequestId: approval.actionRequestId,
          toolSlug: approval.toolSlug,
          payloadHash: approval.payloadHash,
        },
      });
      throw new ConflictError("Approval has expired and cannot authorize execution", "APPROVAL_EXPIRED");
    }

    if (approval.agent.status !== "ACTIVE") {
      throw new ForbiddenError("Agent is no longer active", "AGENT_INACTIVE");
    }

    const dbTool = await this.db.tool.findUnique({
      where: {
        organizationId_slug: {
          organizationId: agent.organizationId,
          slug: approval.toolSlug,
        },
      },
    });
    if (dbTool && !dbTool.isEnabled) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: { reason: "TOOL_DEACTIVATED", toolSlug: approval.toolSlug },
      });
      throw new ConflictError("Target tool has been deactivated", "TOOL_DEACTIVATED");
    }

    // Verify the full set of active published policy versions has not drifted (catches newly activated DENY policies)
    const currentActiveVersions = await this.db.policyVersion.findMany({
      where: {
        organizationId: agent.organizationId,
        status: "PUBLISHED",
        isActive: true,
        policy: {
          organizationId: agent.organizationId,
          status: "ACTIVE",
          isEnabled: true,
        },
      },
      select: { id: true },
    });
    const currentSet = [...currentActiveVersions.map((v) => v.id)].sort();
    const boundSet = [...approval.policyVersionIds].sort();
    const policySetDrifted =
      currentSet.length !== boundSet.length ||
      currentSet.some((id, idx) => id !== boundSet[idx]);

    if (policySetDrifted) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_VALIDATION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approval.id,
        payload: {
          reason: "POLICY_CHANGED_SINCE_APPROVAL",
          policyId: approval.policyId,
          policyVersionId: approval.policyVersionId,
        },
      });
      throw new ConflictError(
        "Bound policy version is no longer active or active policy set changed; approval cannot authorize execution",
        "POLICY_CHANGED_SINCE_APPROVAL"
      );
    }

    // Atomically consume approval and claim ActionRequest execution slot
    await this.db.$transaction(async (tx) => {
      const consumed = await tx.approvalRequest.updateMany({
        where: {
          id: approval.id,
          organizationId: agent.organizationId,
          status: "APPROVED",
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          status: "CONSUMED",
          consumedAt: now,
        },
      });
      if (consumed.count !== 1) {
        throw new ConflictError(
          "Approval was concurrently consumed or expired",
          "APPROVAL_CONCURRENT_CONSUME"
        );
      }

      const claimed = await tx.actionRequest.updateMany({
        where: {
          id: approval.actionRequestId,
          organizationId: agent.organizationId,
          status: "APPROVED",
        },
        data: { status: "EXECUTING" },
      });
      if (claimed.count !== 1) {
        throw new ConflictError(
          "Approved action execution slot was already claimed",
          "ACTION_ALREADY_CLAIMED"
        );
      }
    });

    const actionRequestId = approval.actionRequestId;
    await appendAuditEvent(this.db, {
      organizationId: agent.organizationId,
      eventType: "APPROVAL_EXECUTION_AUTHORIZED",
      actorType: "AGENT",
      actorId: agent.agentId,
      resourceType: "APPROVAL_REQUEST",
      resourceId: approval.id,
      payload: {
        actionRequestId,
        toolSlug: approval.toolSlug,
        payloadHash: approval.payloadHash,
        policyId: approval.policyId,
        policyVersionId: approval.policyVersionId,
      },
    });

    const startedAt = new Date();
    await appendAuditEvent(this.db, {
      organizationId: agent.organizationId,
      eventType: "ACTION_EXECUTION_STARTED",
      actorType: "AGENT",
      actorId: agent.agentId,
      resourceType: "ACTION_REQUEST",
      resourceId: actionRequestId,
      payload: {
        approvalId: approval.id,
        toolSlug: toolDef.id,
        payloadHash: normalized.payloadHash,
      },
    });

    try {
      const toolResult = await runWithTimeout(
        toolDef.execute(validatedToolInput, {
          organizationId: agent.organizationId,
          agentId: agent.agentId,
          actionRequestId,
        }),
        toolDef.timeoutMs
      );
      const validatedOutput = toolDef.outputSchema.parse(toolResult.output) as Record<
        string,
        unknown
      >;
      const completedAt = new Date();
      const durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());

      const execRecord = await this.db.executionRecord.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          approvalId: approval.id,
          status: "SUCCEEDED",
          sandboxTool: toolDef.id,
          outputJson: validatedOutput as Prisma.InputJsonValue,
          outputSummary: toolResult.summary,
          startedAt,
          completedAt,
          durationMs,
        },
      });

      await this.transitionStatus(agent.organizationId, actionRequestId, "EXECUTING", "EXECUTED");

      const audit = await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_EXECUTED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "ACTION_REQUEST",
        resourceId: actionRequestId,
        payload: {
          executionId: execRecord.id,
          approvalId: approval.id,
          toolSlug: toolDef.id,
          payloadHash: normalized.payloadHash,
          executionStatus: "SUCCEEDED",
          durationMs,
          outputSummary: toolResult.summary,
        },
      });

      return {
        actionRequestId,
        status: "EXECUTED",
        decision: "ALLOW",
        decisionReason: "Executed following verified human approval",
        policyId: approval.policyId,
        policyVersionId: approval.policyVersionId,
        approvalId: approval.id,
        payloadHash: normalized.payloadHash,
        idempotentReplay: false,
        riskScore: approval.riskScore ?? 0,
        riskLevel: approval.riskLevel ?? "MEDIUM",
        executed: true,
        execution: {
          id: execRecord.id,
          status: execRecord.status,
          sandboxTool: execRecord.sandboxTool,
          output: validatedOutput,
          outputSummary: execRecord.outputSummary,
          errorCode: null,
          errorMessage: null,
          startedAt: execRecord.startedAt,
          completedAt: execRecord.completedAt,
          durationMs: execRecord.durationMs,
        },
        auditEventHash: audit.eventHash,
      };
    } catch (err) {
      const completedAt = new Date();
      const durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());
      const isTimeout = err instanceof Error && err.name === "SandboxTimeoutError";
      const errorCode = isTimeout ? "EXECUTION_TIMEOUT" : "SANDBOX_TOOL_ERROR";
      const safeErrorMessage = isTimeout
        ? `Sandbox tool timed out after ${toolDef.timeoutMs}ms`
        : "Sandbox tool execution failed";

      const execRecord = await this.db.executionRecord.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          approvalId: approval.id,
          status: "FAILED",
          sandboxTool: toolDef.id,
          errorCode,
          errorMessage: safeErrorMessage,
          startedAt,
          completedAt,
          durationMs,
        },
      });

      await this.transitionStatus(agent.organizationId, actionRequestId, "EXECUTING", "FAILED");

      const audit = await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_EXECUTION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "ACTION_REQUEST",
        resourceId: actionRequestId,
        payload: {
          executionId: execRecord.id,
          approvalId: approval.id,
          toolSlug: toolDef.id,
          payloadHash: normalized.payloadHash,
          executionStatus: "FAILED",
          errorCode,
          durationMs,
        },
      });

      return {
        actionRequestId,
        status: "FAILED",
        decision: "ALLOW",
        decisionReason: "Approved action failed during sandbox execution",
        policyId: approval.policyId,
        policyVersionId: approval.policyVersionId,
        approvalId: approval.id,
        payloadHash: normalized.payloadHash,
        idempotentReplay: false,
        riskScore: approval.riskScore ?? 0,
        riskLevel: approval.riskLevel ?? "MEDIUM",
        executed: false,
        execution: {
          id: execRecord.id,
          status: execRecord.status,
          sandboxTool: execRecord.sandboxTool,
          output: null,
          outputSummary: null,
          errorCode: execRecord.errorCode,
          errorMessage: execRecord.errorMessage,
          startedAt: execRecord.startedAt,
          completedAt: execRecord.completedAt,
          durationMs: execRecord.durationMs,
        },
        auditEventHash: audit.eventHash,
      };
    }
  }

  /**
   * Full Action Gateway enforcement & execution pipeline (POST /api/v1/actions/execute).
   */
  async executeAction(
    agent: AuthenticatedAgent,
    rawInput: unknown,
    nowMs: number = Date.now()
  ): Promise<GatewayActionResponse> {
    const validated = this.validateActionRequest(rawInput);
    const normalized = this.normalizeAction(validated);
    const idempotencyKey = validated.idempotencyKey;

    // 0. Enforce per-agent rate limit
    await this.enforceAgentRateLimit(agent, normalized.toolSlug, nowMs);

    // 0b. Resolve registered tool FIRST (unknown tools always return 404 UNKNOWN_TOOL),
    // then enforce agent.allowedToolSlugs allowlist (403 TOOL_NOT_ALLOWED_FOR_AGENT).
    const toolDef = this.resolveRegisteredTool(normalized.toolSlug);
    if (
      agent.allowedToolSlugs.length > 0 &&
      !agent.allowedToolSlugs.includes(normalized.toolSlug)
    ) {
      await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_TOOL_SCOPE_DENIED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "AGENT",
        resourceId: agent.agentId,
        payload: {
          toolSlug: normalized.toolSlug,
          payloadHash: normalized.payloadHash,
        },
      });
      throw new ForbiddenError(
        `Agent is not authorized to invoke tool '${normalized.toolSlug}'`,
        "TOOL_NOT_ALLOWED_FOR_AGENT"
      );
    }

    // 0c. If executing under a human approvalId, enforce full approval binding & single-use consumption
    if (validated.approvalId) {
      const toolInputParsed = toolDef.inputSchema.safeParse(normalized.input);
      if (!toolInputParsed.success) {
        throw new ValidationError("Sandbox tool input validation failed", {
          toolSlug: toolDef.id,
          issues: toolInputParsed.error.flatten().fieldErrors,
        });
      }
      return this.executeWithApproval(
        agent,
        validated.approvalId,
        normalized,
        toolDef,
        toolInputParsed.data,
        nowMs
      );
    }

    // 1. Check idempotency before creating a new ActionRequest
    const preExisting = await this.db.actionRequest.findUnique({
      where: {
        organizationId_agentId_idempotencyKey: {
          organizationId: agent.organizationId,
          agentId: agent.agentId,
          idempotencyKey,
        },
      },
      select: { id: true, payloadHash: true },
    });

    if (preExisting) {
      return this.buildReplayResponse(
        agent.organizationId,
        agent.agentId,
        idempotencyKey,
        normalized.payloadHash
      );
    }

    // 2. Validate tool input BEFORE claiming execution slot
    const toolInputParsed = toolDef.inputSchema.safeParse(normalized.input);
    if (!toolInputParsed.success) {
      throw new ValidationError("Sandbox tool input validation failed", {
        toolSlug: toolDef.id,
        issues: toolInputParsed.error.flatten().fieldErrors,
      });
    }

    // 3. Create ActionRequest with DB-enforced unique(organizationId, agentId, idempotencyKey)
    let actionRequestId: string;
    try {
      const dbTool = await this.db.tool.findUnique({
        where: {
          organizationId_slug: {
            organizationId: agent.organizationId,
            slug: normalized.toolSlug,
          },
        },
        select: { id: true, isEnabled: true },
      });
      if (dbTool && !dbTool.isEnabled) {
        throw new ConflictError("Target tool has been deactivated", "TOOL_DEACTIVATED");
      }

      const created = await this.db.actionRequest.create({
        data: {
          organizationId: agent.organizationId,
          agentId: agent.agentId,
          toolId: dbTool?.id ?? null,
          toolSlug: normalized.toolSlug,
          actionName: normalized.action,
          idempotencyKey,
          correlationId: normalized.correlationId ?? null,
          parametersJson: normalized.input as Prisma.InputJsonValue,
          contextJson: (normalized.context ?? undefined) as Prisma.InputJsonValue | undefined,
          payloadHash: normalized.payloadHash,
          status: "RECEIVED",
        },
        select: { id: true },
      });
      actionRequestId = created.id;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "P2002") {
        // Concurrent duplicate request hit unique constraint; resolve against winning record
        return this.buildReplayResponse(
          agent.organizationId,
          agent.agentId,
          idempotencyKey,
          normalized.payloadHash
        );
      }
      throw err;
    }

    // Audit: request received
    await appendAuditEvent(this.db, {
      organizationId: agent.organizationId,
      eventType: "ACTION_RECEIVED",
      actorType: "AGENT",
      actorId: agent.agentId,
      resourceType: "ACTION_REQUEST",
      resourceId: actionRequestId,
      payload: {
        toolSlug: normalized.toolSlug,
        action: normalized.action,
        payloadHash: normalized.payloadHash,
        correlationId: normalized.correlationId ?? null,
      },
    });

    // 4. Transition RECEIVED -> VALIDATING -> EVALUATING
    await this.transitionStatus(agent.organizationId, actionRequestId, "RECEIVED", "VALIDATING");
    await this.transitionStatus(agent.organizationId, actionRequestId, "VALIDATING", "EVALUATING");

    // 5. Evaluate policy deterministically (fail-closed)
    const { evaluation, risk, evaluatedVersionIds } = await this.evaluateActionPolicy(
      agent,
      normalized,
      toolDef
    );

    const [, riskRecord] = await this.db.$transaction([
      this.db.evaluation.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          agentId: agent.agentId,
          toolSlug: normalized.toolSlug,
          actionName: normalized.action,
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
      }),
      this.db.riskAssessment.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          score: risk.score,
          level: risk.level,
          weightsJson: risk.weights as unknown as Prisma.InputJsonValue,
          breakdownJson: risk.breakdown as unknown as Prisma.InputJsonValue,
        },
      }),
    ]);

    // 6. Enforce decision
    if (evaluation.decision === "DENY") {
      await this.transitionStatus(agent.organizationId, actionRequestId, "EVALUATING", "DENIED", {
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        decision: "DENY",
        decisionReason: evaluation.explanation,
      });

      const audit = await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_DENIED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "ACTION_REQUEST",
        resourceId: actionRequestId,
        payload: {
          toolSlug: normalized.toolSlug,
          action: normalized.action,
          payloadHash: normalized.payloadHash,
          policyId: evaluation.policyId,
          policyVersionId: evaluation.policyVersionId,
          decision: "DENY",
          reason: evaluation.explanation,
          riskScore: risk.score,
        },
      });

      return {
        actionRequestId,
        status: "DENIED",
        decision: "DENY",
        decisionReason: evaluation.explanation,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        approvalId: null,
        payloadHash: normalized.payloadHash,
        idempotentReplay: false,
        riskScore: risk.score,
        riskLevel: risk.level,
        executed: false,
        execution: null,
        auditEventHash: audit.eventHash,
      };
    }

    if (evaluation.decision === "REQUIRE_APPROVAL") {
      await this.transitionStatus(
        agent.organizationId,
        actionRequestId,
        "EVALUATING",
        "REQUIRES_APPROVAL",
        {
          policyId: evaluation.policyId,
          policyVersionId: evaluation.policyVersionId,
          decision: "REQUIRE_APPROVAL",
          decisionReason: evaluation.explanation,
        }
      );

      const expiresAt = new Date(nowMs + this.approvalTtlMs);
      const actionSummary = `${agent.agentName} requested ${toolDef.id}.${normalized.action}`;

      const approvalRecord = await this.db.approvalRequest.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          agentId: agent.agentId,
          toolSlug: toolDef.id,
          actionName: normalized.action,
          payloadHash: normalized.payloadHash,
          policyId: evaluation.policyId,
          policyVersionId: evaluation.policyVersionId,
          policyVersionIds: evaluatedVersionIds,
          riskAssessmentId: riskRecord.id,
          riskScore: risk.score,
          riskLevel: risk.level,
          actionSummary,
          status: "PENDING",
          reason: evaluation.explanation,
          expiresAt,
        },
      });

      const audit = await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "APPROVAL_REQUESTED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "APPROVAL_REQUEST",
        resourceId: approvalRecord.id,
        payload: {
          actionRequestId,
          toolSlug: normalized.toolSlug,
          action: normalized.action,
          payloadHash: normalized.payloadHash,
          policyId: evaluation.policyId,
          policyVersionId: evaluation.policyVersionId,
          decision: "REQUIRE_APPROVAL",
          reason: evaluation.explanation,
          riskScore: risk.score,
          expiresAt: expiresAt.toISOString(),
        },
      });

      return {
        actionRequestId,
        status: "REQUIRES_APPROVAL",
        decision: "REQUIRE_APPROVAL",
        decisionReason: evaluation.explanation,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        approvalId: approvalRecord.id,
        payloadHash: normalized.payloadHash,
        idempotentReplay: false,
        riskScore: risk.score,
        riskLevel: risk.level,
        executed: false,
        execution: null,
        auditEventHash: audit.eventHash,
      };
    }

    // 7. ALLOW -> Atomically claim EXECUTING transition so handler executes at most once
    const claimed = await this.transitionStatus(
      agent.organizationId,
      actionRequestId,
      "EVALUATING",
      "EXECUTING",
      {
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        decision: "ALLOW",
        decisionReason: evaluation.explanation,
      }
    );
    if (!claimed) {
      throw new ConflictError("Action execution slot was already claimed");
    }

    const startedAt = new Date();
    await appendAuditEvent(this.db, {
      organizationId: agent.organizationId,
      eventType: "ACTION_EXECUTION_STARTED",
      actorType: "AGENT",
      actorId: agent.agentId,
      resourceType: "ACTION_REQUEST",
      resourceId: actionRequestId,
      payload: {
        toolSlug: toolDef.id,
        action: normalized.action,
        payloadHash: normalized.payloadHash,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
      },
    });

    try {
      const toolResult = await runWithTimeout(
        toolDef.execute(toolInputParsed.data, {
          organizationId: agent.organizationId,
          agentId: agent.agentId,
          actionRequestId,
        }),
        toolDef.timeoutMs
      );

      const validatedOutput = toolDef.outputSchema.parse(toolResult.output) as Record<
        string,
        unknown
      >;
      const completedAt = new Date();
      const durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());

      const execRecord = await this.db.executionRecord.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          status: "SUCCEEDED",
          sandboxTool: toolDef.id,
          outputJson: validatedOutput as Prisma.InputJsonValue,
          outputSummary: toolResult.summary,
          startedAt,
          completedAt,
          durationMs,
        },
      });

      await this.transitionStatus(agent.organizationId, actionRequestId, "EXECUTING", "EXECUTED");

      const audit = await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_EXECUTED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "ACTION_REQUEST",
        resourceId: actionRequestId,
        payload: {
          executionId: execRecord.id,
          toolSlug: toolDef.id,
          payloadHash: normalized.payloadHash,
          policyId: evaluation.policyId,
          policyVersionId: evaluation.policyVersionId,
          decision: "ALLOW",
          executionStatus: "SUCCEEDED",
          durationMs,
          outputSummary: toolResult.summary,
        },
      });

      return {
        actionRequestId,
        status: "EXECUTED",
        decision: "ALLOW",
        decisionReason: evaluation.explanation,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        approvalId: null,
        payloadHash: normalized.payloadHash,
        idempotentReplay: false,
        riskScore: risk.score,
        riskLevel: risk.level,
        executed: true,
        execution: {
          id: execRecord.id,
          status: execRecord.status,
          sandboxTool: execRecord.sandboxTool,
          output: validatedOutput,
          outputSummary: execRecord.outputSummary,
          errorCode: null,
          errorMessage: null,
          startedAt: execRecord.startedAt,
          completedAt: execRecord.completedAt,
          durationMs: execRecord.durationMs,
        },
        auditEventHash: audit.eventHash,
      };
    } catch (err) {
      const completedAt = new Date();
      const durationMs = Math.max(0, completedAt.getTime() - startedAt.getTime());
      const isTimeout = err instanceof Error && err.name === "SandboxTimeoutError";
      const errorCode = isTimeout ? "EXECUTION_TIMEOUT" : "SANDBOX_TOOL_ERROR";
      const safeErrorMessage = isTimeout
        ? `Sandbox tool timed out after ${toolDef.timeoutMs}ms`
        : "Sandbox tool execution failed";

      const execRecord = await this.db.executionRecord.create({
        data: {
          organizationId: agent.organizationId,
          actionRequestId,
          status: "FAILED",
          sandboxTool: toolDef.id,
          errorCode,
          errorMessage: safeErrorMessage,
          startedAt,
          completedAt,
          durationMs,
        },
      });

      await this.transitionStatus(agent.organizationId, actionRequestId, "EXECUTING", "FAILED");

      const audit = await appendAuditEvent(this.db, {
        organizationId: agent.organizationId,
        eventType: "ACTION_EXECUTION_FAILED",
        actorType: "AGENT",
        actorId: agent.agentId,
        resourceType: "ACTION_REQUEST",
        resourceId: actionRequestId,
        payload: {
          executionId: execRecord.id,
          toolSlug: toolDef.id,
          payloadHash: normalized.payloadHash,
          executionStatus: "FAILED",
          errorCode,
          durationMs,
        },
      });

      return {
        actionRequestId,
        status: "FAILED",
        decision: "ALLOW",
        decisionReason: evaluation.explanation,
        policyId: evaluation.policyId,
        policyVersionId: evaluation.policyVersionId,
        approvalId: null,
        payloadHash: normalized.payloadHash,
        idempotentReplay: false,
        riskScore: risk.score,
        riskLevel: risk.level,
        executed: false,
        execution: {
          id: execRecord.id,
          status: execRecord.status,
          sandboxTool: execRecord.sandboxTool,
          output: null,
          outputSummary: null,
          errorCode: execRecord.errorCode,
          errorMessage: execRecord.errorMessage,
          startedAt: execRecord.startedAt,
          completedAt: execRecord.completedAt,
          durationMs: execRecord.durationMs,
        },
        auditEventHash: audit.eventHash,
      };
    }
  }

  private resolveReadScope(
    actor:
      | { kind: "human"; human: AuthenticatedHuman }
      | { kind: "agent"; agent: AuthenticatedAgent }
  ): { organizationId: string; agentId?: string } {
    if (actor.kind === "human") {
      assertPermission(actor.human.role, "agent:read");
      return { organizationId: actor.human.organizationId };
    }
    return {
      organizationId: actor.agent.organizationId,
      agentId: actor.agent.agentId,
    };
  }

  async listActions(
    actor:
      | { kind: "human"; human: AuthenticatedHuman }
      | { kind: "agent"; agent: AuthenticatedAgent },
    limit = 50
  ) {
    const scope = this.resolveReadScope(actor);
    return this.db.actionRequest.findMany({
      where: {
        organizationId: scope.organizationId,
        ...(scope.agentId ? { agentId: scope.agentId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(100, Math.max(1, limit)),
      include: {
        executionRecords: { orderBy: { executedAt: "desc" }, take: 1 },
      },
    });
  }

  async getAction(
    actor:
      | { kind: "human"; human: AuthenticatedHuman }
      | { kind: "agent"; agent: AuthenticatedAgent },
    actionId: string
  ) {
    const scope = this.resolveReadScope(actor);
    const action = await this.db.actionRequest.findFirst({
      where: {
        id: actionId,
        organizationId: scope.organizationId,
        ...(scope.agentId ? { agentId: scope.agentId } : {}),
      },
      include: {
        evaluations: { orderBy: { createdAt: "desc" }, take: 1 },
        riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 },
        executionRecords: { orderBy: { executedAt: "desc" }, take: 1 },
      },
    });
    if (!action) {
      throw new NotFoundError("Action request not found");
    }
    return action;
  }

  async getActionExecution(
    actor:
      | { kind: "human"; human: AuthenticatedHuman }
      | { kind: "agent"; agent: AuthenticatedAgent },
    actionId: string
  ) {
    const scope = this.resolveReadScope(actor);
    const action = await this.db.actionRequest.findFirst({
      where: {
        id: actionId,
        organizationId: scope.organizationId,
        ...(scope.agentId ? { agentId: scope.agentId } : {}),
      },
      select: { id: true, status: true, decision: true },
    });
    if (!action) {
      throw new NotFoundError("Action request not found");
    }

    const execution = await this.db.executionRecord.findFirst({
      where: {
        actionRequestId: action.id,
        organizationId: scope.organizationId,
      },
      orderBy: { executedAt: "desc" },
    });

    if (!execution) {
      throw new NotFoundError(
        "No execution record exists for this action request",
        "EXECUTION_NOT_FOUND"
      );
    }

    return execution;
  }
}

export { ForbiddenError };
