import { NextRequest, NextResponse } from "next/server";
import { handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const session = await requireHumanSession(request);
    return NextResponse.json({ session }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
