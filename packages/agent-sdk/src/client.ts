import {
  GatewayActionRequestSchema,
  GatewayEvaluateActionRequestSchema,
  type GatewayActionRequest,
  type GatewayEvaluateActionRequest,
} from "@mandate/shared-types";

export interface MandateClientOptions {
  baseUrl: string;
  agentToken: string;
  fetchImpl?: typeof fetch;
}

export interface ExecuteActionResult {
  actionRequestId: string;
  status: string;
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  decisionReason: string;
  policyId: string | null;
  policyVersionId: string | null;
  payloadHash: string;
  idempotentReplay: boolean;
  riskScore: number;
  riskLevel: string;
  executed: boolean;
  execution: {
    id: string;
    status: string;
    sandboxTool: string;
    output?: Record<string, unknown> | null;
    outputSummary?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    durationMs: number;
  } | null;
  auditEventHash?: string;
}

export interface EvaluateActionResult {
  evaluationId: string;
  toolRegistered: boolean;
  payloadHash: string;
  evaluation: {
    decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
    explanation: string;
    policyId: string | null;
    policyVersionId: string | null;
  };
  risk: {
    score: number;
    level: string;
  };
  auditEventHash: string;
}

/**
 * Typed client SDK for autonomous AI agents.
 * All tool invocations are strictly routed through /api/v1/actions/*;
 * no direct sandbox tool execution or policy bypass exists in the SDK.
 * Note: A client-side SDK response is never proof of authorization.
 */
export class MandateAgentClient {
  private readonly baseUrl: string;
  private readonly agentToken: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MandateClientOptions) {
    if (!options.baseUrl) {
      throw new Error("MandateAgentClient requires baseUrl");
    }
    if (!options.agentToken) {
      throw new Error("MandateAgentClient requires agentToken");
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.agentToken = options.agentToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async evaluate(input: GatewayEvaluateActionRequest): Promise<EvaluateActionResult> {
    const validated = GatewayEvaluateActionRequestSchema.parse(input);
    const response = await this.fetchImpl(`${this.baseUrl}/api/v1/actions/evaluate`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.agentToken}`,
      },
      body: JSON.stringify(validated),
    });

    const body = (await response.json()) as EvaluateActionResult & {
      error?: { code: string; message: string };
    };

    if (!response.ok) {
      throw new Error(body.error?.message ?? `Gateway evaluation failed (${response.status})`);
    }
    return body;
  }

  async execute(input: GatewayActionRequest): Promise<ExecuteActionResult> {
    const validated = GatewayActionRequestSchema.parse(input);
    const response = await this.fetchImpl(`${this.baseUrl}/api/v1/actions/execute`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.agentToken}`,
      },
      body: JSON.stringify(validated),
    });

    const body = (await response.json()) as ExecuteActionResult & {
      error?: { code: string; message: string };
    };

    if (
      !response.ok &&
      response.status !== 202 &&
      response.status !== 403 &&
      response.status !== 502
    ) {
      throw new Error(body.error?.message ?? `Gateway request failed (${response.status})`);
    }

    return body;
  }

  async getActionStatus(actionRequestId: string): Promise<{ action: unknown }> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/api/v1/actions/${encodeURIComponent(actionRequestId)}`,
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${this.agentToken}`,
        },
      }
    );

    const body = (await response.json()) as {
      action: unknown;
      error?: { code: string; message: string };
    };

    if (!response.ok) {
      throw new Error(body.error?.message ?? `Failed to fetch action status (${response.status})`);
    }

    return body;
  }

  async getActionExecution(actionRequestId: string): Promise<{ execution: unknown }> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/api/v1/actions/${encodeURIComponent(actionRequestId)}/execution`,
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${this.agentToken}`,
        },
      }
    );

    const body = (await response.json()) as {
      execution: unknown;
      error?: { code: string; message: string };
    };

    if (!response.ok) {
      throw new Error(
        body.error?.message ?? `Failed to fetch action execution (${response.status})`
      );
    }

    return body;
  }
}
