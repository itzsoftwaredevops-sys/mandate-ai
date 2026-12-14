import { NextRequest, NextResponse } from "next/server";
import { RegisterRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  setSessionCookie,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const body = RegisterRequestSchema.parse(await parseJsonBody(request));
    const result = await getIdentityService().registerUser(body);

    const response = NextResponse.json(
      {
        user: result.user,
        organization: result.organization,
        role: result.role,
      },
      { status: 201 }
    );
    setSessionCookie(response, result.sessionToken);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
