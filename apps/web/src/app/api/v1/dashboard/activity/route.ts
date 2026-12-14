import { NextRequest, NextResponse } from "next/server";
import { DashboardActivityQuerySchema } from "@mandate/shared-types";
import { getDashboardService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const sp = request.nextUrl.searchParams;
    const query = DashboardActivityQuerySchema.parse({
      ...(sp.get("decision") ? { decision: sp.get("decision") } : {}),
      ...(sp.get("status") ? { status: sp.get("status") } : {}),
      ...(sp.get("agentId") ? { agentId: sp.get("agentId") } : {}),
      ...(sp.get("toolSlug") ? { toolSlug: sp.get("toolSlug") } : {}),
      ...(sp.get("riskLevel") ? { riskLevel: sp.get("riskLevel") } : {}),
      ...(sp.get("dateFrom") ? { dateFrom: sp.get("dateFrom") } : {}),
      ...(sp.get("dateTo") ? { dateTo: sp.get("dateTo") } : {}),
      ...(sp.get("limit") ? { limit: sp.get("limit") } : {}),
      ...(sp.get("offset") ? { offset: sp.get("offset") } : {}),
    });
    const activity = await getDashboardService().getActivity(actor, query);
    return NextResponse.json(activity, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
