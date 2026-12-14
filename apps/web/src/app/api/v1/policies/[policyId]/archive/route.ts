import { NextRequest, NextResponse } from "next/server";
import { getPolicyService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ policyId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { policyId } = await context.params;
    const policy = await getPolicyService().archivePolicy(actor, policyId);
    return NextResponse.json({ policy }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
