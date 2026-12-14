import { NextRequest, NextResponse } from "next/server";
import { getAuditService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const checkpoints = await getAuditService().listCheckpoints(actor);
    return NextResponse.json({ checkpoints }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const created = await getAuditService().createCheckpoint(actor);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
