import { describe, expect, it } from "vitest";
import {
  generateCredentialToken,
  generateCredentialTokenAsync,
  hashSecret,
  hashSecretAsync,
  verifySecret,
  verifySecretAsync,
} from "./crypto";

describe("core credential hashing (sync & F-12 async scrypt)", () => {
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

  it("supports async scrypt compatible with existing sync hashes and rejects malformed inputs", async () => {
    const syncHash = hashSecret("SeededPassword!2026");
    const asyncHash = await hashSecretAsync("SeededPassword!2026");

    expect(await verifySecretAsync("SeededPassword!2026", syncHash)).toBe(true);
    expect(verifySecret("SeededPassword!2026", asyncHash)).toBe(true);
    expect(await verifySecretAsync("WrongPassword", asyncHash)).toBe(false);

    // Malformed hashes and salts must return false cleanly
    expect(await verifySecretAsync("pw", "")).toBe(false);
    expect(await verifySecretAsync("pw", "bcrypt$abc$def")).toBe(false);
    expect(await verifySecretAsync("pw", "scrypt$$1234")).toBe(false);
    expect(await verifySecretAsync("pw", "scrypt$salt$not-hex")).toBe(false);
    expect(await verifySecretAsync("pw", "scrypt$salt$abcd")).toBe(false);

    const cred = await generateCredentialTokenAsync("mdt_ag");
    expect(await verifySecretAsync(cred.rawToken, cred.secretHash)).toBe(true);
  });

  it("keeps the Node.js event loop responsive during concurrent async verifications", async () => {
    const hash = await hashSecretAsync("ConcurrentPassword!2026");
    let timerTicks = 0;
    const interval = setInterval(() => {
      timerTicks += 1;
    }, 10);

    try {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => verifySecretAsync("ConcurrentPassword!2026", hash))
      );
      expect(results.every(Boolean)).toBe(true);
      expect(timerTicks).toBeGreaterThanOrEqual(1);
    } finally {
      clearInterval(interval);
    }
  });
});
