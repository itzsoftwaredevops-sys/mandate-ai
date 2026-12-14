import { NextRequest, NextResponse } from "next/server";
import { getPolicyService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ policyId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { policyId } = await context.params;
    const result = await getPolicyService().getPolicy(actor, policyId);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
