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
    const result = await getActionGateway().executeAction(agent, body);

    const status =
      result.status === "EXECUTED"
        ? 200
        : result.status === "REQUIRES_APPROVAL"
          ? 202
          : result.status === "DENIED"
            ? 403
            : 502;

    return NextResponse.json(result, { status });
  } catch (error) {
    return handleApiError(error);
  }
}
