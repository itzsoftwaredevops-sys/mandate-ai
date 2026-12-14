import { NextRequest, NextResponse } from "next/server";
import { CreateAgentRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const agents = await getIdentityService().listAgents(actor);
    return NextResponse.json({ agents }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const body = CreateAgentRequestSchema.parse(await parseJsonBody(request));
    const agent = await getIdentityService().createAgent(actor, body);
    return NextResponse.json({ agent }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
