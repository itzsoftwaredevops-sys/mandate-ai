import { NextRequest, NextResponse } from "next/server";
import { CreateOrganizationRequestSchema } from "@mandate/shared-types";
import {
  getIdentityService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const organizations = await getIdentityService().listOrganizationsForUser(actor);
    return NextResponse.json({ organizations }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const body = CreateOrganizationRequestSchema.parse(await parseJsonBody(request));
    const created = await getIdentityService().createOrganization(actor, body);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
