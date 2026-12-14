import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "mandate-ai-control-plane",
      version: "1.0.0-rc.2",
      apiVersion: "v1",
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
