import { NextRequest, NextResponse } from "next/server";
import { ListApprovalsQuerySchema } from "@mandate/shared-types";
import { getApprovalService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const sp = request.nextUrl.searchParams;
    const rawQuery = {
      ...(sp.get("status") ? { status: sp.get("status") } : {}),
      ...(sp.get("agentId") ? { agentId: sp.get("agentId") } : {}),
      ...(sp.get("toolSlug") ? { toolSlug: sp.get("toolSlug") } : {}),
      ...(sp.get("requestedById") ? { requestedById: sp.get("requestedById") } : {}),
      ...(sp.get("createdAfter") ? { createdAfter: sp.get("createdAfter") } : {}),
      ...(sp.get("createdBefore") ? { createdBefore: sp.get("createdBefore") } : {}),
      ...(sp.get("expiresBefore") ? { expiresBefore: sp.get("expiresBefore") } : {}),
      ...(sp.get("limit") ? { limit: sp.get("limit") } : {}),
      ...(sp.get("offset") ? { offset: sp.get("offset") } : {}),
    };
    const query = ListApprovalsQuerySchema.parse(rawQuery);
    const result = await getApprovalService().listApprovals(actor, query);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
