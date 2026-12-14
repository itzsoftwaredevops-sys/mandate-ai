import { NextRequest, NextResponse } from "next/server";
import { getApprovalService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ approvalId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { approvalId } = await context.params;
    const approval = await getApprovalService().getApproval(actor, approvalId);
    return NextResponse.json({ approval }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
