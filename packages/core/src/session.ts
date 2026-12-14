import { createHmac, timingSafeEqual } from "node:crypto";
import { UnauthorizedError } from "./errors";

export const MANDATE_SESSION_COOKIE = "mandate_session";
const DEFAULT_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export interface SessionPayload {
  sub: string;
  orgId: string;
  iat: number;
  exp: number;
}

function assertSecret(secret: string): void {
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SESSION_SECRET must be at least 16 characters");
  }
}

function signEncoded(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(`v1.${encodedPayload}`, "utf8").digest("base64url");
}

export function createSessionToken(
  input: { userId: string; organizationId: string; ttlSeconds?: number; nowMs?: number },
  secret: string
): string {
  assertSecret(secret);
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const ttl = input.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const payload: SessionPayload = {
    sub: input.userId,
    orgId: input.organizationId,
    iat: nowSec,
    exp: nowSec + ttl,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signEncoded(encodedPayload, secret);
  return `v1.${encodedPayload}.${signature}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowMs: number = Date.now()
): SessionPayload {
  assertSecret(secret);
  if (!token || typeof token !== "string") {
    throw new UnauthorizedError("Invalid session token");
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    throw new UnauthorizedError("Malformed session token");
  }
  const encodedPayload = parts[1];
  const providedSig = parts[2];
  if (!encodedPayload || !providedSig) {
    throw new UnauthorizedError("Malformed session token");
  }

  const expectedSig = signEncoded(encodedPayload, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new UnauthorizedError("Invalid session signature");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    throw new UnauthorizedError("Invalid session payload");
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof (parsed as SessionPayload).sub !== "string" ||
    typeof (parsed as SessionPayload).orgId !== "string" ||
    typeof (parsed as SessionPayload).iat !== "number" ||
    typeof (parsed as SessionPayload).exp !== "number"
  ) {
    throw new UnauthorizedError("Invalid session claims");
  }

  const payload = parsed as SessionPayload;
  const nowSec = Math.floor(nowMs / 1000);
  if (payload.exp <= nowSec) {
    throw new UnauthorizedError("Session expired", "SESSION_EXPIRED");
  }

  return payload;
}
