import { NextRequest, NextResponse } from "next/server";
import { getPolicyService, handleApiError, requireHumanSession } from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ evaluationId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { evaluationId } = await context.params;
    const evaluation = await getPolicyService().getEvaluation(actor, evaluationId);
    return NextResponse.json({ evaluation }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
