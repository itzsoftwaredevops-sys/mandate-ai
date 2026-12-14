import { NextRequest, NextResponse } from "next/server";
import {
  getIdentityService,
  handleApiError,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ agentId: string; credentialId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { agentId, credentialId } = await context.params;
    const credential = await getIdentityService().revokeAgentCredential(
      actor,
      agentId,
      credentialId
    );
    return NextResponse.json({ credential }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
