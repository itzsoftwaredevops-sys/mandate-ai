import { NextRequest, NextResponse } from "next/server";
import { getDashboardService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const overview = await getDashboardService().getOverview(actor);
    return NextResponse.json(overview, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
