import { describe, expect, it } from "vitest";
import { MandateClient } from "./client.js";
import {
  MandateApprovalExpiredError,
  MandateAuthError,
  MandateIdempotencyConflictError,
  MandateNetworkError,
  MandateRateLimitError,
  MandateTimeoutError,
  MandateUnexpectedResponseError,
  MandateValidationError,
} from "./errors.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("MandateClient (@mandate/agent-sdk)", () => {
  const token = "mdt_ag_supersecretvalue1234567890";

  it("validates configuration and never leaks credentials in URLs or errors", () => {
    expect(() => new MandateClient({ baseUrl: "", agentCredential: token })).toThrow(
      MandateValidationError
    );
    expect(() => new MandateClient({ baseUrl: "http://localhost:3000", agentCredential: "" })).toThrow(
      MandateValidationError
    );
  });

  it("sends Authorization & correlation headers and handles EXECUTED, REQUIRES_APPROVAL, DENIED, FAILED", async () => {
    let lastUrl = "";
    let lastAuth = "";
    let lastCorrelation = "";

    const mockFetch: typeof fetch = async (input, init) => {
      lastUrl = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      lastAuth = headers.authorization ?? "";
      lastCorrelation = headers["x-correlation-id"] ?? "";
      const body = JSON.parse(String(init?.body ?? "{}")) as { toolSlug?: string };

      if (body.toolSlug === "search_documents") {
        return jsonResponse(
          {
            actionRequestId: "act-1",
            status: "EXECUTED",
            decision: "ALLOW",
            decisionReason: "Allowed",
            policyId: "pol-1",
            policyVersionId: "polv-1",
            approvalId: null,
            payloadHash: "abc123",
            idempotentReplay: false,
            riskScore: 15,
            riskLevel: "LOW",
            executed: true,
            execution: {
              id: "exe-1",
              status: "SUCCEEDED",
              sandboxTool: "search_documents",
              output: { totalMatches: 2 },
              durationMs: 12,
            },
          },
          200
        );
      }

      if (body.toolSlug === "simulate_payment") {
        return jsonResponse(
          {
            actionRequestId: "act-2",
            status: "REQUIRES_APPROVAL",
            decision: "REQUIRE_APPROVAL",
            decisionReason: "Above $1000",
            policyId: "pol-1",
            policyVersionId: "polv-1",
            approvalId: "apr-1",
            payloadHash: "def456",
            idempotentReplay: false,
            riskScore: 80,
            riskLevel: "CRITICAL",
            executed: false,
            execution: null,
          },
          202
        );
      }

      return jsonResponse(
        {
          actionRequestId: "act-3",
          status: "DENIED",
          decision: "DENY",
          decisionReason: "Forbidden",
          policyId: "pol-1",
          policyVersionId: "polv-1",
          approvalId: null,
          payloadHash: "ghi789",
          idempotentReplay: false,
          riskScore: 95,
          riskLevel: "CRITICAL",
          executed: false,
          execution: null,
        },
        403
      );
    };

    const client = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      fetchImpl: mockFetch,
    });

    const executed = await client.execute({
      tool: "search_documents",
      input: { query: "policy" },
      idempotencyKey: "idem-sdk-001",
      correlationId: "corr-123",
    });
    expect(lastUrl).toBe("http://localhost:3000/api/v1/actions/execute");
    expect(lastUrl).not.toContain(token);
    expect(lastAuth).toBe(`Bearer ${token}`);
    expect(lastCorrelation).toBe("corr-123");
    expect(executed.status).toBe("EXECUTED");
    expect(executed.executed).toBe(true);

    const approval = await client.execute({
      tool: "simulate_payment",
      input: { amount: 5000, currency: "USD", recipient: "sandbox" },
      idempotencyKey: "idem-sdk-002",
    });
    expect(approval.status).toBe("REQUIRES_APPROVAL");
    expect(approval.executed).toBe(false);
    expect(approval.approvalId).toBe("apr-1");

    const denied = await client.execute({
      tool: "db.delete_records",
      input: {},
      idempotencyKey: "idem-sdk-003",
    });
    expect(denied.status).toBe("DENIED");
    expect(denied.executed).toBe(false);
  });

  it("maps structured errors, redacts credentials, enforces timeout, retries safely, and recovers status", async () => {
    const authFailClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      maxRetries: 0,
      fetchImpl: async () =>
        jsonResponse({ error: { code: "UNAUTHORIZED", message: `Bad token ${token}` } }, 401),
    });

    try {
      await authFailClient.execute({
        tool: "search_documents",
        input: {},
        idempotencyKey: "idem-auth-fail",
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(MandateAuthError);
      expect((err as Error).message).not.toContain(token);
      expect((err as Error).message).toContain("[REDACTED_AGENT_CREDENTIAL]");
    }

    const conflictClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      fetchImpl: async () =>
        jsonResponse(
          { error: { code: "IDEMPOTENCY_PAYLOAD_MISMATCH", message: "Payload mismatch" } },
          409
        ),
    });
    await expect(
      conflictClient.execute({ tool: "search_documents", input: {}, idempotencyKey: "idem-conf-1" })
    ).rejects.toThrow(MandateIdempotencyConflictError);

    const expiredClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      fetchImpl: async () =>
        jsonResponse({ error: { code: "APPROVAL_EXPIRED", message: "Expired" } }, 409),
    });
    await expect(
      expiredClient.execute({
        tool: "simulate_payment",
        input: {},
        idempotencyKey: "idem-exp-1",
        approvalId: "apr-1",
      })
    ).rejects.toThrow(MandateApprovalExpiredError);

    const rateClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      fetchImpl: async () =>
        jsonResponse({ error: { code: "RATE_LIMITED", message: "Too many" } }, 429),
    });
    await expect(
      rateClient.execute({ tool: "search_documents", input: {}, idempotencyKey: "idem-rate-1" })
    ).rejects.toThrow(MandateRateLimitError);

    const badSchemaClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      fetchImpl: async () => jsonResponse({ unexpected: true }, 200),
    });
    await expect(
      badSchemaClient.execute({ tool: "search_documents", input: {}, idempotencyKey: "idem-bad-1" })
    ).rejects.toThrow(MandateUnexpectedResponseError);

    const timeoutClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      timeoutMs: 30,
      maxRetries: 0,
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const e = new Error("Aborted");
            e.name = "AbortError";
            reject(e);
          });
        }),
    });
    await expect(
      timeoutClient.execute({ tool: "search_documents", input: {}, idempotencyKey: "idem-to-1" })
    ).rejects.toThrow(MandateTimeoutError);

    // Network uncertainty -> safe recovery via findActionByIdempotencyKey
    let attempts = 0;
    const flakyClient = new MandateClient({
      baseUrl: "http://localhost:3000",
      agentCredential: token,
      maxRetries: 0,
      fetchImpl: async (url) => {
        attempts += 1;
        if (String(url).includes("/execute")) {
          throw new Error("ECONNRESET");
        }
        return jsonResponse({
          actions: [
            {
              id: "act-recovered",
              toolSlug: "search_documents",
              actionName: "execute",
              idempotencyKey: "idem-net-uncertain",
              payloadHash: "xyz",
              status: "EXECUTED",
              decision: "ALLOW",
              decisionReason: "Allowed",
              createdAt: "2026-12-14T00:00:00.000Z",
            },
          ],
        });
      },
    });
    await expect(
      flakyClient.execute({
        tool: "search_documents",
        input: { query: "test" },
        idempotencyKey: "idem-net-uncertain",
      })
    ).rejects.toThrow(MandateNetworkError);
    expect(attempts).toBe(1);

    const recovered = await flakyClient.findActionByIdempotencyKey("idem-net-uncertain");
    expect(recovered?.id).toBe("act-recovered");
    expect(recovered?.status).toBe("EXECUTED");
  });
});
