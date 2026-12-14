import { NextRequest, NextResponse } from "next/server";
import { CreatePolicyVersionRequestSchema } from "@mandate/shared-types";
import {
  getPolicyService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ policyId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { policyId } = await context.params;
    const versions = await getPolicyService().listPolicyVersions(actor, policyId);
    return NextResponse.json({ versions }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ policyId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { policyId } = await context.params;
    const body = CreatePolicyVersionRequestSchema.parse(await parseJsonBody(request));
    const version = await getPolicyService().createPolicyVersion(actor, policyId, body);
    return NextResponse.json({ version }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
