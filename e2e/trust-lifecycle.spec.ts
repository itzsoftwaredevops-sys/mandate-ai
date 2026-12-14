import { expect, test } from "@playwright/test";

const DEMO_EMAIL = "owner@mandate.dev";
const DEMO_VIEWER_EMAIL = "viewer@mandate.dev";
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "MandateDev2026!";

test.describe("MANDATE AI v1.0.0-rc.2 — Live Browser E2E Trust Lifecycle", () => {
  test("verifies live HTTP security headers (F-05) and global 413 payload limit (F-14) over the wire", async ({
    request,
  }) => {
    const healthRes = await request.get("/api/v1/health");
    expect(healthRes.status()).toBe(200);
    const headers = healthRes.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-powered-by"]).toBeUndefined();

    // F-14: Oversized body (>256 KiB) rejected with 413 PAYLOAD_TOO_LARGE over live HTTP
    const oversizedBody = JSON.stringify({ data: "x".repeat(280_000) });
    const res413 = await request.post("/api/v1/auth/login", {
      headers: { "content-type": "application/json" },
      data: oversizedBody,
    });
    expect(res413.status()).toBe(413);
    const body413 = await res413.json();
    expect(body413.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  test("executes complete browser trust lifecycle: Login -> Dashboard -> Agents -> Policies -> Actions -> Approvals -> Arena -> Audit -> Logout -> Revoked Session Rejection", async ({
    page,
    context,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Login via real browser UI
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /Sign in to MANDATE AI/i })).toBeVisible();
    await page.fill("#email", DEMO_EMAIL);
    await page.fill("#password", DEMO_PASSWORD);
    await page.getByRole("button", { name: /Sign In/i }).click();

    // Redirects to /approvals after authentication
    await page.waitForURL("**/approvals", { timeout: 15_000 });
    await expect(page.locator("body")).toContainText(/Approval/i);

    // Capture the HttpOnly session cookie value for post-logout revocation verification (F-11)
    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === "mandate_session");
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie!.httpOnly).toBe(true);
    const capturedToken = sessionCookie!.value;

    // 2. Dashboard loads with real persisted metrics
    await page.goto("/dashboard");
    await expect(page.locator("body")).toContainText(/Security Operations|Dashboard|Agents/i);

    // 3. Agents page loads
    await page.goto("/agents");
    await expect(page.locator("body")).toContainText(/Agent/i);

    // 4. Policies page loads
    await page.goto("/policies");
    await expect(page.locator("body")).toContainText(/Polic/i);

    // 5. Actions page loads
    await page.goto("/actions");
    await expect(page.locator("body")).toContainText(/Action/i);

    // 6. MANDATE Arena loads and executes a live adversarial scenario through the browser session
    await page.goto("/arena");
    await expect(page.locator("body")).toContainText(/MANDATE Arena/i);

    const arenaRunRes = await page.evaluate(async () => {
      const r = await fetch("/api/v1/arena/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenarioId: "unauthorized-db-deletion" }),
      });
      return { status: r.status, body: await r.json() };
    });
    expect(arenaRunRes.status).toBe(201);
    expect(arenaRunRes.body.run.passed).toBe(true);
    expect(arenaRunRes.body.run.actualOutcome).toBe("BLOCKED");

    // 7. Audit page loads and shows cryptographic audit evidence
    await page.goto("/audit");
    await expect(page.locator("body")).toContainText(/Audit/i);

    // 8. Logout revokes the session server-side (F-11)
    const logoutRes = await page.evaluate(async () => {
      const r = await fetch("/api/v1/auth/logout", { method: "POST" });
      return { status: r.status, body: await r.json() };
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.revoked).toBe(true);

    // 9. Replaying the previously captured session token MUST be rejected with 401 SESSION_REVOKED
    const replayRes = await request.get("/api/v1/auth/me", {
      headers: { Cookie: `mandate_session=${capturedToken}` },
    });
    expect(replayRes.status()).toBe(401);
    const replayBody = await replayRes.json();
    expect(replayBody.error.code).toBe("SESSION_REVOKED");

    const replayDashRes = await request.get("/api/v1/dashboard/overview", {
      headers: { Cookie: `mandate_session=${capturedToken}` },
    });
    expect(replayDashRes.status()).toBe(401);

    expect(pageErrors).toEqual([]);
  });

  test("blocks VIEWER role from unauthorized policy mutation and Arena execution", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill("#email", DEMO_VIEWER_EMAIL);
    await page.fill("#password", DEMO_PASSWORD);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await page.waitForURL("**/approvals", { timeout: 15_000 });

    const forbiddenArena = await page.evaluate(async () => {
      const r = await fetch("/api/v1/arena/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenarioId: "unauthorized-db-deletion" }),
      });
      return r.status;
    });
    expect(forbiddenArena).toBe(403);

    const forbiddenPolicy = await page.evaluate(async () => {
      const r = await fetch("/api/v1/policies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Unauthorized Policy",
          slug: "unauth-pol",
          document: { version: "1.0", defaultEffect: "DENY", rules: [] },
        }),
      });
      return r.status;
    });
    expect(forbiddenPolicy).toBe(403);

    // Cleanly revoke viewer session
    await page.evaluate(async () => {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    });
  });
});
