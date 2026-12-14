import { NextRequest, NextResponse } from "next/server";
import { CancelApprovalRequestSchema } from "@mandate/shared-types";
import {
  getApprovalService,
  handleApiError,
  parseOptionalJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ approvalId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { approvalId } = await context.params;
    const body = CancelApprovalRequestSchema.parse(await parseOptionalJsonBody(request));
    const result = await getApprovalService().cancelRequest(actor, approvalId, body);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
