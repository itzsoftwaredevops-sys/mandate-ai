import { NextRequest, NextResponse } from "next/server";
import { RequestExplanationSchema } from "@mandate/shared-types";
import {
  getRiskAndExplanationService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const body = RequestExplanationSchema.parse(await parseJsonBody(request));
    const result = await getRiskAndExplanationService().explainTarget(
      actor,
      body.targetType,
      body.targetId,
      body.optInAiExplanation
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
