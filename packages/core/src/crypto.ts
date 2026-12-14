import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_KEYLEN = 64;

function scryptAsync(secret: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, keylen, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

function parseScryptHash(storedHash: string): { salt: string; expected: Buffer } | null {
  if (typeof storedHash !== "string") {
    return null;
  }
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return null;
  }
  const salt = parts[1];
  const expectedHex = parts[2];
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex) || expectedHex.length % 2 !== 0) {
    return null;
  }
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== SCRYPT_KEYLEN) {
    return null;
  }
  return { salt, expected };
}

export function hashSecret(secret: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(secret, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export async function hashSecretAsync(secret: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(secret, salt, SCRYPT_KEYLEN)).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  const parsed = parseScryptHash(storedHash);
  if (!parsed) {
    return false;
  }
  const derived = scryptSync(secret, parsed.salt, SCRYPT_KEYLEN);
  if (derived.length !== parsed.expected.length) {
    return false;
  }
  return timingSafeEqual(derived, parsed.expected);
}

export async function verifySecretAsync(secret: string, storedHash: string): Promise<boolean> {
  const parsed = parseScryptHash(storedHash);
  if (!parsed) {
    return false;
  }
  const derived = await scryptAsync(secret, parsed.salt, SCRYPT_KEYLEN);
  if (derived.length !== parsed.expected.length) {
    return false;
  }
  return timingSafeEqual(derived, parsed.expected);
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

export async function generateCredentialTokenAsync(prefix = "mdt_ag"): Promise<{
  rawToken: string;
  keyPrefix: string;
  secretHash: string;
}> {
  const randomPart = randomBytes(24).toString("hex");
  const rawToken = `${prefix}_${randomPart}`;
  const keyPrefix = rawToken.slice(0, prefix.length + 9);
  const secretHash = await hashSecretAsync(rawToken);
  return { rawToken, keyPrefix, secretHash };
}
