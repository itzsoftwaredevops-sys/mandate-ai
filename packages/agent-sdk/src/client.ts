import { z } from "zod";
import {
  GatewayActionRequestSchema,
  GatewayEvaluateActionRequestSchema,
} from "@mandate/shared-types";
import {
  MandateApprovalExpiredError,
  MandateAuthError,
  MandateAuthorizationError,
  MandateIdempotencyConflictError,
  MandateNetworkError,
  MandateRateLimitError,
  MandateServerError,
  MandateTimeoutError,
  MandateUnexpectedResponseError,
  MandateValidationError,
} from "./errors.js";

export interface MandateClientOptions {
  baseUrl: string;
  /** Preferred credential property */
  agentCredential?: string;
  /** Backwards-compatible alias for agentCredential */
  agentToken?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ExecuteActionInput {
  tool?: string;
  toolSlug?: string;
  action?: string;
  input?: Record<string, unknown>;
  idempotencyKey: string;
  approvalId?: string;
  correlationId?: string;
  resource?: string;
  context?: {
    sessionId?: string;
    traceId?: string;
    reason?: string;
  };
}

export interface EvaluateActionInput {
  tool?: string;
  toolSlug?: string;
  action?: string;
  input?: Record<string, unknown>;
  correlationId?: string;
  resource?: string;
  context?: {
    sessionId?: string;
    traceId?: string;
    reason?: string;
  };
}

const ExecutionSummarySchema = z.object({
  id: z.string(),
  status: z.string(),
  sandboxTool: z.string(),
  output: z.record(z.string(), z.unknown()).nullable().optional(),
  outputSummary: z.string().nullable().optional(),
  errorCode: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  durationMs: z.number(),
});

const ExecuteActionResponseSchema = z.object({
  actionRequestId: z.string(),
  status: z.enum(["EXECUTED", "REQUIRES_APPROVAL", "DENIED", "FAILED"]),
  decision: z.enum(["ALLOW", "DENY", "REQUIRE_APPROVAL"]),
  decisionReason: z.string(),
  policyId: z.string().nullable(),
  policyVersionId: z.string().nullable(),
  approvalId: z.string().nullable().optional(),
  payloadHash: z.string(),
  idempotentReplay: z.boolean(),
  riskScore: z.number(),
  riskLevel: z.string(),
  executed: z.boolean(),
  execution: ExecutionSummarySchema.nullable(),
  auditEventHash: z.string().optional(),
});

export type ExecuteActionResult = z.infer<typeof ExecuteActionResponseSchema>;

const EvaluateActionResponseSchema = z.object({
  evaluationId: z.string(),
  toolRegistered: z.boolean(),
  payloadHash: z.string(),
  evaluation: z.object({
    decision: z.enum(["ALLOW", "DENY", "REQUIRE_APPROVAL"]),
    explanation: z.string(),
    policyId: z.string().nullable(),
    policyVersionId: z.string().nullable(),
  }),
  risk: z.object({
    score: z.number(),
    level: z.string(),
  }),
  auditEventHash: z.string(),
});

export type EvaluateActionResult = z.infer<typeof EvaluateActionResponseSchema>;

export interface ActionRecordSummary {
  id: string;
  toolSlug: string;
  actionName: string;
  idempotencyKey: string;
  payloadHash: string;
  status: string;
  decision: string | null;
  decisionReason: string | null;
  createdAt: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapHttpError(status: number, body: { error?: { code?: string; message?: string; details?: unknown } }): never {
  const apiCode = body.error?.code;
  const message = body.error?.message ?? `MANDATE gateway request failed (${status})`;

  if (status === 401) throw new MandateAuthError(message, apiCode);
  if (status === 403) throw new MandateAuthorizationError(message, apiCode);
  if (status === 400 || status === 422 || status === 404) {
    throw new MandateValidationError(message, status, apiCode, body.error?.details);
  }
  if (status === 409) {
    if (apiCode === "APPROVAL_EXPIRED") {
      throw new MandateApprovalExpiredError(message, apiCode);
    }
    throw new MandateIdempotencyConflictError(message, apiCode ?? "CONFLICT");
  }
  if (status === 429) throw new MandateRateLimitError(message, apiCode);
  throw new MandateServerError(message, status, apiCode);
}

/**
 * Typed server-side SDK for integrating autonomous AI agents with MANDATE AI.
 *
 * Security invariants:
 * - All executions route strictly through /api/v1/actions/*; no bypass exists.
 * - Credentials are sent exclusively via Authorization header (never in URLs or logs).
 * - A client-side SDK response is never proof of authorization.
 */
export class MandateClient {
  private readonly baseUrl: string;
  private readonly credential: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MandateClientOptions) {
    if (!options.baseUrl || !options.baseUrl.trim()) {
      throw new MandateValidationError("MandateClient requires a non-empty baseUrl");
    }
    const cred = (options.agentCredential ?? options.agentToken ?? "").trim();
    if (!cred) {
      throw new MandateValidationError("MandateClient requires agentCredential");
    }

    if (typeof globalThis !== "undefined" && "window" in globalThis) {
      console.warn(
        "[MANDATE SDK SECURITY WARNING] MandateClient was initialized in a browser environment. " +
          "Never expose privileged agent credentials in browser bundles or client storage."
      );
    }

    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.credential = cred;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 1));
    this.retryDelayMs = Math.max(10, options.retryDelayMs ?? 200);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async requestJson(
    method: "GET" | "POST",
    path: string,
    options: {
      body?: unknown;
      correlationId?: string;
      safeToRetry: boolean;
      acceptedStatuses?: number[];
    }
  ): Promise<{ status: number; data: unknown }> {
    const attempts = options.safeToRetry ? this.maxRetries + 1 : 1;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const headers: Record<string, string> = {
          authorization: `Bearer ${this.credential}`,
        };
        if (options.body !== undefined) {
          headers["content-type"] = "application/json";
        }
        if (options.correlationId) {
          headers["x-correlation-id"] = options.correlationId;
        }

        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
        });

        let parsedBody: unknown;
        try {
          parsedBody = await response.json();
        } catch {
          throw new MandateUnexpectedResponseError(
            `Gateway returned non-JSON response (HTTP ${response.status})`
          );
        }

        const accepted = options.acceptedStatuses ?? [];
        if (response.ok || accepted.includes(response.status)) {
          return { status: response.status, data: parsedBody };
        }

        // Only retry 502/503/504 transient errors when explicitly marked safeToRetry
        if (
          options.safeToRetry &&
          attempt < attempts &&
          (response.status === 502 || response.status === 503 || response.status === 504)
        ) {
          await sleep(this.retryDelayMs * attempt);
          continue;
        }

        mapHttpError(
          response.status,
          parsedBody as { error?: { code?: string; message?: string; details?: unknown } }
        );
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          lastErr = new MandateTimeoutError(this.timeoutMs);
        } else if (
          err instanceof MandateAuthError ||
          err instanceof MandateAuthorizationError ||
          err instanceof MandateValidationError ||
          err instanceof MandateApprovalExpiredError ||
          err instanceof MandateIdempotencyConflictError ||
          err instanceof MandateRateLimitError ||
          err instanceof MandateServerError ||
          err instanceof MandateUnexpectedResponseError
        ) {
          throw err;
        } else {
          lastErr = new MandateNetworkError(
            err instanceof Error ? err.message : "Network error communicating with MANDATE gateway"
          );
        }

        if (options.safeToRetry && attempt < attempts) {
          await sleep(this.retryDelayMs * attempt);
          continue;
        }
        throw lastErr;
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastErr;
  }

  async evaluate(input: EvaluateActionInput): Promise<EvaluateActionResult> {
    const toolSlug = input.tool ?? input.toolSlug;
    const payload = GatewayEvaluateActionRequestSchema.parse({
      toolSlug,
      action: input.action ?? "execute",
      input: input.input ?? {},
      correlationId: input.correlationId,
      resource: input.resource,
      context: input.context,
    });

    const { data } = await this.requestJson("POST", "/api/v1/actions/evaluate", {
      body: payload,
      correlationId: payload.correlationId,
      safeToRetry: true,
    });

    const parsed = EvaluateActionResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new MandateUnexpectedResponseError(
        "Unexpected response schema from /api/v1/actions/evaluate",
        parsed.error.flatten()
      );
    }
    return parsed.data;
  }

  async execute(input: ExecuteActionInput): Promise<ExecuteActionResult> {
    const toolSlug = input.tool ?? input.toolSlug;
    const payload = GatewayActionRequestSchema.parse({
      toolSlug,
      action: input.action ?? "execute",
      input: input.input ?? {},
      idempotencyKey: input.idempotencyKey,
      approvalId: input.approvalId,
      correlationId: input.correlationId,
      resource: input.resource,
      context: input.context,
    });

    // Safe to retry ONLY because idempotencyKey is required and enforced server-side.
    const { data } = await this.requestJson("POST", "/api/v1/actions/execute", {
      body: payload,
      correlationId: payload.correlationId,
      safeToRetry: Boolean(payload.idempotencyKey && !payload.approvalId),
      acceptedStatuses: [200, 202, 403, 502],
    });

    // If 403 was an agent-level auth error (e.g. AGENT_INACTIVE) rather than a policy DENY outcome
    if (
      data &&
      typeof data === "object" &&
      "error" in data &&
      !("actionRequestId" in data)
    ) {
      mapHttpError(
        403,
        data as { error?: { code?: string; message?: string; details?: unknown } }
      );
    }

    const parsed = ExecuteActionResponseSchema.safeParse(data);
    if (!parsed.success) {
      throw new MandateUnexpectedResponseError(
        "Unexpected response schema from /api/v1/actions/execute",
        parsed.error.flatten()
      );
    }
    return parsed.data;
  }

  async getActionStatus(actionRequestId: string): Promise<{ action: ActionRecordSummary }> {
    const { data } = await this.requestJson(
      "GET",
      `/api/v1/actions/${encodeURIComponent(actionRequestId)}`,
      { safeToRetry: true }
    );
    return data as { action: ActionRecordSummary };
  }

  async getActionExecution(actionRequestId: string): Promise<{ execution: unknown }> {
    const { data } = await this.requestJson(
      "GET",
      `/api/v1/actions/${encodeURIComponent(actionRequestId)}/execution`,
      { safeToRetry: true }
    );
    return data as { execution: unknown };
  }

  async listActions(limit = 50): Promise<{ actions: ActionRecordSummary[] }> {
    const { data } = await this.requestJson("GET", `/api/v1/actions?limit=${limit}`, {
      safeToRetry: true,
    });
    return data as { actions: ActionRecordSummary[] };
  }

  /**
   * Recovery helper for network uncertainty: locates an existing action by its
   * idempotencyKey without submitting a new action request.
   */
  async findActionByIdempotencyKey(idempotencyKey: string): Promise<ActionRecordSummary | null> {
    const { actions } = await this.listActions(100);
    return actions.find((a) => a.idempotencyKey === idempotencyKey) ?? null;
  }
}

export { MandateClient as MandateAgentClient };
