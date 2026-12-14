import { NextRequest, NextResponse } from "next/server";
import { getArenaService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    await requireHumanSession(request);
    const scenarios = getArenaService().listScenarios();
    return NextResponse.json({ scenarios }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
