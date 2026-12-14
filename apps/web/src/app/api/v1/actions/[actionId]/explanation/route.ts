import { NextRequest, NextResponse } from "next/server";
import {
  getRiskAndExplanationService,
  handleApiError,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ actionId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { actionId } = await context.params;
    const optIn = request.nextUrl.searchParams.get("optIn") !== "false";
    const result = await getRiskAndExplanationService().explainTarget(
      actor,
      "ACTION",
      actionId,
      optIn
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
