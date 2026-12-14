import { NextRequest, NextResponse } from "next/server";
import { getAuditService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const checkpointId = request.nextUrl.searchParams.get("checkpointId") ?? undefined;
    const bundle = await getAuditService().exportEvidenceBundle(actor, checkpointId);
    return NextResponse.json(bundle, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
