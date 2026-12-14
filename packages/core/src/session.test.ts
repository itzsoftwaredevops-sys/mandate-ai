import { describe, expect, it } from "vitest";
import { createSessionToken, verifySessionToken } from "./session";

const TEST_SECRET = "test-session-secret-key-at-least-32-chars";

describe("human session tokens", () => {
  it("creates and verifies a valid signed session token", () => {
    const nowMs = 1_700_000_000_000;
    const token = createSessionToken(
      { userId: "usr_1", organizationId: "org_1", ttlSeconds: 3600, nowMs },
      TEST_SECRET
    );

    const claims = verifySessionToken(token, TEST_SECRET, nowMs + 1000);
    expect(claims.sub).toBe("usr_1");
    expect(claims.orgId).toBe("org_1");
  });

  it("rejects expired session tokens", () => {
    const nowMs = 1_700_000_000_000;
    const token = createSessionToken(
      { userId: "usr_1", organizationId: "org_1", ttlSeconds: 60, nowMs },
      TEST_SECRET
    );

    expect(() => verifySessionToken(token, TEST_SECRET, nowMs + 61_000)).toThrow(
      /Session expired/
    );
  });

  it("rejects tampered payload or signature", () => {
    const token = createSessionToken(
      { userId: "usr_1", organizationId: "org_1" },
      TEST_SECRET
    );
    const [version, payload, sig] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: "usr_admin", orgId: "org_victim", iat: 1, exp: 9_999_999_999 })
    ).toString("base64url");

    expect(() => verifySessionToken(`${version}.${tamperedPayload}.${sig}`, TEST_SECRET)).toThrow(
      /Invalid session signature/
    );
    expect(() => verifySessionToken(`${version}.${payload}.bad_sig`, TEST_SECRET)).toThrow(
      /Invalid session signature/
    );
    expect(() => verifySessionToken("malformed-token", TEST_SECRET)).toThrow(
      /Malformed session token/
    );
  });
});
