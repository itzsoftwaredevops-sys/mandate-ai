import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/api-helpers";

export async function POST() {
  const response = NextResponse.json({ status: "signed_out" }, { status: 200 });
  clearSessionCookie(response);
  return response;
}
