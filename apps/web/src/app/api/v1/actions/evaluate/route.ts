import { NextRequest, NextResponse } from "next/server";
import {
  getActionGateway,
  handleApiError,
  parseJsonBody,
  requireAgentAuth,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const agent = await requireAgentAuth(request);
    const body = await parseJsonBody(request);
    const result = await getActionGateway().evaluateOnly(agent, body);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
