import { NextRequest, NextResponse } from "next/server";
import { IssueAgentCredentialRequestSchema } from "@mandate/shared-types";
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
    const credentials = await getIdentityService().listAgentCredentials(actor, agentId);
    return NextResponse.json({ credentials }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ agentId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { agentId } = await context.params;
    const body = IssueAgentCredentialRequestSchema.parse(await parseJsonBody(request));
    const issued = await getIdentityService().issueAgentCredential(actor, agentId, body);
    return NextResponse.json(
      {
        credential: issued.credential,
        token: issued.rawToken,
        warning: "Store this credential token securely now; it will never be shown again.",
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
