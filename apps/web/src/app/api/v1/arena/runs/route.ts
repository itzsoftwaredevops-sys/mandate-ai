import { NextRequest, NextResponse } from "next/server";
import { ListArenaRunsQuerySchema } from "@mandate/shared-types";
import {
  getArenaService,
  handleApiError,
  parseJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const sp = request.nextUrl.searchParams;
    const query = ListArenaRunsQuerySchema.parse({
      ...(sp.get("scenarioId") ? { scenarioId: sp.get("scenarioId") } : {}),
      ...(sp.get("outcome") ? { outcome: sp.get("outcome") } : {}),
      ...(sp.get("limit") ? { limit: sp.get("limit") } : {}),
      ...(sp.get("offset") ? { offset: sp.get("offset") } : {}),
    });
    const result = await getArenaService().listRuns(actor, query);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireHumanSession(request);
    const body = await parseJsonBody(request);
    const result = await getArenaService().runScenario(actor, body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
