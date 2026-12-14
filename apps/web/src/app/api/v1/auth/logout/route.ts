import { NextRequest, NextResponse } from "next/server";
import { MANDATE_SESSION_COOKIE } from "@mandate/core";
import {
  assertSameOriginForCookieAuth,
  clearSessionCookie,
  extractBearerToken,
  getIdentityService,
  handleApiError,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const bearerToken = extractBearerToken(request);
    const cookieToken = request.cookies.get(MANDATE_SESSION_COOKIE)?.value ?? null;
    if (!bearerToken && cookieToken) {
      assertSameOriginForCookieAuth(request);
    } else if (!bearerToken) {
      assertSameOriginForCookieAuth(request);
    }

    const tokenToRevoke = bearerToken ?? cookieToken;
    let revoked = false;
    if (tokenToRevoke) {
      const result = await getIdentityService().logoutSession(tokenToRevoke);
      revoked = result.revoked;
    }

    const response = NextResponse.json(
      { status: "signed_out", revoked },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
