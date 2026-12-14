import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  ActionGateway,
  ApprovalService,
  ArenaService,
  AuditService,
  DashboardService,
  ForbiddenError,
  IdentityService,
  MANDATE_SESSION_COOKIE,
  MandateError,
  PolicyService,
  PrismaIdentityStore,
  RiskAndExplanationService,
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

export function getPolicyService(): PolicyService {
  return new PolicyService(prisma);
}

let sharedActionGateway: ActionGateway | null = null;
export function getActionGateway(): ActionGateway {
  if (!sharedActionGateway) {
    sharedActionGateway = new ActionGateway(prisma);
  }
  return sharedActionGateway;
}

export function getApprovalService(): ApprovalService {
  return new ApprovalService(prisma);
}

export function getAuditService(): AuditService {
  return new AuditService(prisma);
}

let sharedRiskAndExplanationService: RiskAndExplanationService | null = null;
export function getRiskAndExplanationService(): RiskAndExplanationService {
  if (!sharedRiskAndExplanationService) {
    sharedRiskAndExplanationService = new RiskAndExplanationService(prisma);
  }
  return sharedRiskAndExplanationService;
}

export function getDashboardService(): DashboardService {
  return new DashboardService(prisma);
}

let sharedArenaService: ArenaService | null = null;
export function getArenaService(): ArenaService {
  if (!sharedArenaService) {
    sharedArenaService = new ArenaService(prisma);
  }
  return sharedArenaService;
}

const authRateWindows = new Map<string, number[]>();

export function enforceAuthRateLimit(
  request: NextRequest,
  bucket: string,
  maxPerMinute = 20
): void {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const cutoff = now - 60_000;
  const timestamps = (authRateWindows.get(key) ?? []).filter((t) => t > cutoff);
  if (timestamps.length >= maxPerMinute) {
    authRateWindows.set(key, timestamps);
    throw new MandateError(
      429,
      "AUTH_RATE_LIMITED",
      "Too many authentication attempts. Please retry shortly."
    );
  }
  timestamps.push(now);
  authRateWindows.set(key, timestamps);
}

export async function requireHumanOrAgent(
  request: NextRequest
): Promise<
  | { kind: "human"; human: AuthenticatedHuman }
  | { kind: "agent"; agent: AuthenticatedAgent }
> {
  const bearer = extractBearerToken(request);
  if (bearer && bearer.startsWith("mdt_ag_")) {
    return { kind: "agent", agent: await requireAgentAuth(request) };
  }
  return { kind: "human", human: await requireHumanSession(request) };
}

export function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Enforces same-origin CSRF protection for cookie-authenticated state-changing requests.
 */
export function assertSameOriginForCookieAuth(request: NextRequest): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return;
  }
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    return;
  }
  let originHost: string;
  try {
    originHost = new URL(originHeader).host;
  } catch {
    throw new ForbiddenError("Invalid Origin header", "CSRF_ORIGIN_MISMATCH");
  }

  const requestHost = request.headers.get("host");
  const allowedHosts = new Set<string>();
  if (requestHost) allowedHosts.add(requestHost);
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try {
      allowedHosts.add(new URL(process.env.NEXT_PUBLIC_APP_URL).host);
    } catch {
      // Ignore malformed env URL
    }
  }

  if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
    throw new ForbiddenError("Cross-origin state-changing request rejected", "CSRF_ORIGIN_MISMATCH");
  }
}

export async function requireHumanSession(request: NextRequest): Promise<AuthenticatedHuman> {
  const bearerToken = extractBearerToken(request);
  if (bearerToken) {
    return getIdentityService().resolveSession(bearerToken);
  }
  const cookieToken = request.cookies.get(MANDATE_SESSION_COOKIE)?.value;
  if (!cookieToken) {
    throw new UnauthorizedError("Authentication required");
  }
  assertSameOriginForCookieAuth(request);
  return getIdentityService().resolveSession(cookieToken);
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

export async function parseOptionalJsonBody(request: NextRequest): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) {
    return {};
  }
  try {
    return JSON.parse(text);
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
