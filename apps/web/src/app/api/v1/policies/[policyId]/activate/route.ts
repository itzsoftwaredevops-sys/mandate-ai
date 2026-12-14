import { NextRequest, NextResponse } from "next/server";
import { ActivatePolicyRequestSchema } from "@mandate/shared-types";
import {
  getPolicyService,
  handleApiError,
  parseOptionalJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ policyId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { policyId } = await context.params;
    const body = ActivatePolicyRequestSchema.parse(await parseOptionalJsonBody(request));
    const result = await getPolicyService().activatePolicy(actor, policyId, body);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
