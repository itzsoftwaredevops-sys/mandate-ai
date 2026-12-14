import { NextRequest, NextResponse } from "next/server";
import {
  assertSameOriginForCookieAuth,
  clearSessionCookie,
  handleApiError,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginForCookieAuth(request);
    const response = NextResponse.json({ status: "signed_out" }, { status: 200 });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
