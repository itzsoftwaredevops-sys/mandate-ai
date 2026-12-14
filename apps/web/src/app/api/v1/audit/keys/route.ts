import { NextRequest, NextResponse } from "next/server";
import { getAuditService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const keys = await getAuditService().listPublicSigningKeys(actor);
    return NextResponse.json({ keys }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
