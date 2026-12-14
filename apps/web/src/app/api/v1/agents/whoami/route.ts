import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireAgentAuth } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const agent = await requireAgentAuth(request);
    return NextResponse.json({ agent }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
