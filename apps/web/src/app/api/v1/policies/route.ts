import { NextRequest, NextResponse } from "next/server";
import { CreatePolicyRequestSchema } from "@mandate/shared-types";
import {
  getPolicyService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const policies = await getPolicyService().listPolicies(actor);
    return NextResponse.json({ policies }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const body = CreatePolicyRequestSchema.parse(await parseJsonBody(request));
    const created = await getPolicyService().createPolicy(actor, body);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
