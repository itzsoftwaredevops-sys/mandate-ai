import { NextRequest, NextResponse } from "next/server";
import { EvaluatePolicyRequestSchema } from "@mandate/shared-types";
import {
  extractBearerToken,
  getPolicyService,
  handleApiError,
  parseJsonBody,
  requireAgentAuth,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const bearer = extractBearerToken(request);
    const isAgentBearer = Boolean(bearer && bearer.startsWith("mdt_ag_"));

    const actor = isAgentBearer
      ? ({ kind: "agent", agent: await requireAgentAuth(request) } as const)
      : ({ kind: "human", human: await requireHumanSession(request) } as const);

    const body = EvaluatePolicyRequestSchema.parse(await parseJsonBody(request));
    const result = await getPolicyService().evaluatePolicy(actor, body);

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
