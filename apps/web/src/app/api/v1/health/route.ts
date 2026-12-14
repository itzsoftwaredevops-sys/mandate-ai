import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "mandate-ai-control-plane",
      apiVersion: "v1",
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
