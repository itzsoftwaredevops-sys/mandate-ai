import { NextRequest, NextResponse } from "next/server";
import {
  getRiskAndExplanationService,
  handleApiError,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const summary = await getRiskAndExplanationService().getOrganizationRiskSummary(actor);
    return NextResponse.json(summary, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
