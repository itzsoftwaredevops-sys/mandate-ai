import { NextRequest, NextResponse } from "next/server";
import { RejectActionRequestSchema } from "@mandate/shared-types";
import {
  getApprovalService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ approvalId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { approvalId } = await context.params;
    const body = RejectActionRequestSchema.parse(await parseJsonBody(request));
    const result = await getApprovalService().rejectRequest(actor, approvalId, body);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
