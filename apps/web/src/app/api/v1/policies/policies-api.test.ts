import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as listPoliciesRoute, POST as createPolicyRoute } from "./route";
import { POST as evaluatePolicyRoute } from "./evaluate/route";

describe("Phase 2 /api/v1/policies route authentication & error handling", () => {
  it("rejects unauthenticated requests to GET/POST /api/v1/policies with 401", async () => {
    const getReq = new NextRequest("http://localhost:3000/api/v1/policies", { method: "GET" });
    const getRes = await listPoliciesRoute(getReq);
    expect(getRes.status).toBe(401);
    const getBody = (await getRes.json()) as { error: { code: string } };
    expect(getBody.error.code).toBe("UNAUTHORIZED");

    const postReq = new NextRequest("http://localhost:3000/api/v1/policies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Test", slug: "test-pol", document: {} }),
    });
    const postRes = await createPolicyRoute(postReq);
    expect(postRes.status).toBe(401);
  });

  it("rejects unauthenticated requests to POST /api/v1/policies/evaluate with 401", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/policies/evaluate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ agentId: "agt-1", toolSlug: "finance.get_invoice_status" }),
    });
    const res = await evaluatePolicyRoute(req);
    expect(res.status).toBe(401);
  });
});
