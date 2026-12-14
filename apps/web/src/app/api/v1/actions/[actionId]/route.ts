import { NextRequest, NextResponse } from "next/server";
import {
  getActionGateway,
  handleApiError,
  requireHumanOrAgent,
} from "@/lib/api-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ actionId: string }> }
) {
  try {
    const actor = await requireHumanOrAgent(request);
    const { actionId } = await context.params;
    const action = await getActionGateway().getAction(actor, actionId);
    return NextResponse.json({ action }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
