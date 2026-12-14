import { NextRequest, NextResponse } from "next/server";
import { getAuditService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const sp = request.nextUrl.searchParams;
    const limit = sp.get("limit") ? Number(sp.get("limit")) : 50;
    const offset = sp.get("offset") ? Number(sp.get("offset")) : 0;
    const eventType = sp.get("eventType") ?? undefined;

    const result = await getAuditService().listEvents(actor, {
      limit: Number.isFinite(limit) ? limit : 50,
      offset: Number.isFinite(offset) ? offset : 0,
      eventType,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
