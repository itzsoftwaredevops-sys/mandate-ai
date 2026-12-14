import { NextRequest, NextResponse } from "next/server";
import { LoginRequestSchema } from "@mandate/shared-types";
import {
  enforceAuthRateLimit,
  getIdentityService,
  handleApiError,
  parseJsonBody,
  setSessionCookie,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    enforceAuthRateLimit(request, "login");
    const body = LoginRequestSchema.parse(await parseJsonBody(request));
    const result = await getIdentityService().loginUser(body);

    const response = NextResponse.json(
      {
        user: result.user,
        organization: result.organization,
        role: result.role,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    setSessionCookie(response, result.sessionToken);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
