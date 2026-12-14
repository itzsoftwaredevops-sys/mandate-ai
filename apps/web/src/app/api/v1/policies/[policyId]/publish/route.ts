import { NextRequest, NextResponse } from "next/server";
import { PublishPolicyRequestSchema } from "@mandate/shared-types";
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
    const body = PublishPolicyRequestSchema.parse(await parseOptionalJsonBody(request));
    const version = await getPolicyService().publishPolicy(actor, policyId, body);
    return NextResponse.json({ version }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
