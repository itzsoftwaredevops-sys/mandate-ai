import { NextRequest, NextResponse } from "next/server";
import { UpdateAgentRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ agentId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { agentId } = await context.params;
    const agent = await getIdentityService().getAgent(actor, agentId);
    return NextResponse.json({ agent }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ agentId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { agentId } = await context.params;
    const body = UpdateAgentRequestSchema.parse(await parseJsonBody(request));
    const agent = await getIdentityService().updateAgent(actor, agentId, body);
    return NextResponse.json({ agent }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
