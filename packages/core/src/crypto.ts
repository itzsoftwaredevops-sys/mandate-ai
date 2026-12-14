import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_KEYLEN = 64;

export function hashSecret(secret: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(secret, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex) {
    return false;
  }
  const derived = scryptSync(secret, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
}

export function generateCredentialToken(prefix = "mdt_ag"): {
  rawToken: string;
  keyPrefix: string;
  secretHash: string;
} {
  const randomPart = randomBytes(24).toString("hex");
  const rawToken = `${prefix}_${randomPart}`;
  const keyPrefix = rawToken.slice(0, prefix.length + 9);
  const secretHash = hashSecret(rawToken);
  return { rawToken, keyPrefix, secretHash };
}
