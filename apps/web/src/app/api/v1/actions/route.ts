import { NextRequest, NextResponse } from "next/server";
import {
  getActionGateway,
  handleApiError,
  requireHumanOrAgent,
} from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireHumanOrAgent(request);
    const limitParam = request.nextUrl.searchParams.get("limit");
    const limit = limitParam ? Number(limitParam) : 50;
    const actions = await getActionGateway().listActions(
      actor,
      Number.isFinite(limit) ? limit : 50
    );
    return NextResponse.json({ actions }, { status: 200 });
  } catch (error) {
    return handleApiError(error);
  }
}
