import { NextRequest, NextResponse } from "next/server";
import { getArenaService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { runId } = await context.params;
    const run = await getArenaService().getRun(actor, runId);
    return NextResponse.json({ run }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
