import { NextRequest, NextResponse } from "next/server";
import { getAuditService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ checkpointId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { checkpointId } = await context.params;
    const checkpoint = await getAuditService().getCheckpoint(actor, checkpointId);
    return NextResponse.json({ checkpoint }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
