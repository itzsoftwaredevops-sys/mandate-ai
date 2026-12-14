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
    const execution = await getActionGateway().getActionExecution(actor, actionId);
    return NextResponse.json({ execution }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
