import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { assertSameOriginForCookieAuth } from "./api-helpers";

describe("assertSameOriginForCookieAuth", () => {
  it("allows same-origin mutating requests and GET requests", () => {
    const sameOriginPost = new NextRequest("http://localhost:3000/api/v1/agents", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    expect(() => assertSameOriginForCookieAuth(sameOriginPost)).not.toThrow();

    const crossOriginGet = new NextRequest("http://localhost:3000/api/v1/agents", {
      method: "GET",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
      },
    });
    expect(() => assertSameOriginForCookieAuth(crossOriginGet)).not.toThrow();
  });

  it("rejects cross-origin mutating requests with CSRF_ORIGIN_MISMATCH", () => {
    const crossOriginPost = new NextRequest("http://localhost:3000/api/v1/agents", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
      },
    });
    expect(() => assertSameOriginForCookieAuth(crossOriginPost)).toThrow(
      /Cross-origin state-changing request rejected/
    );
  });
});
