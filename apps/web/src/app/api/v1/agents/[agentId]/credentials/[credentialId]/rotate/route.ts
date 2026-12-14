import { NextRequest, NextResponse } from "next/server";
import { RotateAgentCredentialRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ agentId: string; credentialId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { agentId, credentialId } = await context.params;

    let rawBody: unknown = {};
    const contentLength = request.headers.get("content-length");
    if (contentLength && contentLength !== "0") {
      rawBody = await parseJsonBody(request);
    }
    const body = RotateAgentCredentialRequestSchema.parse(rawBody);

    const rotated = await getIdentityService().rotateAgentCredential(
      actor,
      agentId,
      credentialId,
      body
    );

    return NextResponse.json(
      {
        revokedCredential: rotated.revokedCredential,
        credential: rotated.newCredential,
        token: rotated.rawToken,
        warning: "Previous credential revoked. Store the new token securely now.",
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
