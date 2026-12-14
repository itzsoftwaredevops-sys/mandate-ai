import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  IdentityService,
  MANDATE_SESSION_COOKIE,
  MandateError,
  PrismaIdentityStore,
  UnauthorizedError,
  prisma,
  type AuthenticatedAgent,
  type AuthenticatedHuman,
} from "@mandate/core";

function getSessionSecret(): string {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("Server misconfiguration: AUTH_SESSION_SECRET must be set (>= 16 chars)");
  }
  return secret;
}

export function getIdentityService(): IdentityService {
  return new IdentityService(new PrismaIdentityStore(prisma), getSessionSecret());
}

export function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

export async function requireHumanSession(request: NextRequest): Promise<AuthenticatedHuman> {
  const cookieToken = request.cookies.get(MANDATE_SESSION_COOKIE)?.value;
  const bearerToken = extractBearerToken(request);
  const token = cookieToken ?? bearerToken;
  if (!token) {
    throw new UnauthorizedError("Authentication required");
  }
  return getIdentityService().resolveSession(token);
}

export async function requireAgentAuth(request: NextRequest): Promise<AuthenticatedAgent> {
  const token = extractBearerToken(request);
  if (!token) {
    throw new UnauthorizedError("Agent bearer credential required", "MISSING_AGENT_CREDENTIAL");
  }
  return getIdentityService().authenticateAgentToken(token);
}

export function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(MANDATE_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(MANDATE_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function parseJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new MandateError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: error.flatten().fieldErrors,
        },
      },
      { status: 400 }
    );
  }

  if (error instanceof MandateError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
      { status: error.statusCode }
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred",
      },
    },
    { status: 500 }
  );
}
