import { describe, expect, it } from "vitest";
import { generateCredentialToken, hashSecret, verifySecret } from "./crypto";

describe("core credential hashing", () => {
  it("hashes and verifies credentials using scrypt with constant-time comparison", () => {
    const { rawToken, keyPrefix, secretHash } = generateCredentialToken("mdt_ag");
    expect(rawToken.startsWith("mdt_ag_")).toBe(true);
    expect(rawToken.startsWith(keyPrefix)).toBe(true);
    expect(secretHash).not.toContain(rawToken);
    expect(verifySecret(rawToken, secretHash)).toBe(true);
    expect(verifySecret(`${rawToken}x`, secretHash)).toBe(false);
  });

  it("produces unique salted hashes for identical inputs", () => {
    const h1 = hashSecret("same-secret-value");
    const h2 = hashSecret("same-secret-value");
    expect(h1).not.toBe(h2);
    expect(verifySecret("same-secret-value", h1)).toBe(true);
    expect(verifySecret("same-secret-value", h2)).toBe(true);
  });
});
