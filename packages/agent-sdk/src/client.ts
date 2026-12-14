import { ExecuteActionRequestSchema, type ExecuteActionRequest } from "@mandate/shared-types";

export interface MandateClientOptions {
  baseUrl: string;
  agentToken: string;
  fetchImpl?: typeof fetch;
}

export interface ExecuteActionResult {
  actionRequestId: string;
  status: string;
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  riskScore: number;
  riskLevel: string;
  approvalId?: string;
  execution?: {
    status: string;
    output?: unknown;
  };
  auditEventHash?: string;
}

/**
 * Typed client SDK for AI agents.
 * All tool invocations are strictly routed through /api/v1/actions/execute;
 * no direct sandbox tool execution or policy bypass exists in the SDK.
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

  async execute(input: ExecuteActionRequest): Promise<ExecuteActionResult> {
    const validated = ExecuteActionRequestSchema.parse(input);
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

    if (!response.ok && response.status !== 202 && response.status !== 403) {
      throw new Error(body.error?.message ?? `Gateway request failed (${response.status})`);
    }

    return body;
  }

  async getActionStatus(actionRequestId: string): Promise<ExecuteActionResult> {
    const response = await this.fetchImpl(
      `${this.baseUrl}/api/v1/actions/${encodeURIComponent(actionRequestId)}`,
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${this.agentToken}`,
        },
      }
    );

    const body = (await response.json()) as ExecuteActionResult & {
      error?: { code: string; message: string };
    };

    if (!response.ok) {
      throw new Error(body.error?.message ?? `Failed to fetch action status (${response.status})`);
    }

    return body;
  }
}
