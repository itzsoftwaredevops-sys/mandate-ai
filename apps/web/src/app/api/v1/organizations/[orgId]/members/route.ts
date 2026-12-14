import { NextRequest, NextResponse } from "next/server";
import { AddMemberRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { orgId } = await context.params;
    const members = await getIdentityService().listMembers(actor, orgId);
    return NextResponse.json({ members }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { orgId } = await context.params;
    const body = AddMemberRequestSchema.parse(await parseJsonBody(request));
    const member = await getIdentityService().addMember(actor, orgId, body);
    return NextResponse.json({ member }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
