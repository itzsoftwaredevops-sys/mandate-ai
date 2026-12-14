import { NextRequest, NextResponse } from "next/server";
import { VerifyAuditRequestSchema } from "@mandate/shared-types";
import {
  getAuditService,
  handleApiError,
  parseOptionalJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const body = VerifyAuditRequestSchema.parse(await parseOptionalJsonBody(request));
    const verification = await getAuditService().verifyOrganizationAudit(actor, body.checkpointId);
    return NextResponse.json(verification, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
