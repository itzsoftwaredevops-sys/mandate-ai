import { NextRequest, NextResponse } from "next/server";
import { UpdateMemberRoleRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ orgId: string; memberId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { orgId, memberId } = await context.params;
    const body = UpdateMemberRoleRequestSchema.parse(await parseJsonBody(request));
    const member = await getIdentityService().updateMemberRole(actor, orgId, memberId, body);
    return NextResponse.json({ member }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
