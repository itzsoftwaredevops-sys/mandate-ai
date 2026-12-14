import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import {
  DEFAULT_MAX_JSON_BODY_BYTES,
  assertSameOriginForCookieAuth,
  enforceAuthRateLimit,
  getActionGateway,
  getArenaService,
  getRiskAndExplanationService,
  handleApiError,
  parseJsonBody,
  parseOptionalJsonBody,
  resetAuthRateLimitStore,
} from "./api-helpers";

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

describe("F-14 — Bounded HTTP JSON request-body parser", () => {
  it("accepts valid JSON under and exactly at the byte limit", async () => {
    const exactPayload = JSON.stringify({ a: "123456" });
    const exactBytes = Buffer.byteLength(exactPayload, "utf8");

    const reqUnder = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: exactPayload,
    });
    await expect(parseJsonBody(reqUnder, { maxBytes: exactBytes + 10 })).resolves.toEqual({
      a: "123456",
    });

    const reqExact = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: exactPayload,
    });
    await expect(parseJsonBody(reqExact, { maxBytes: exactBytes })).resolves.toEqual({
      a: "123456",
    });
  });

  it("rejects payloads 1 byte above the limit with 413 PAYLOAD_TOO_LARGE without leaking content", async () => {
    const secretPayload = JSON.stringify({ secret: "TOP_SECRET_VALUE_SHOULD_NOT_LEAK" });
    const bytes = Buffer.byteLength(secretPayload, "utf8");

    const req = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: secretPayload,
    });

    let caught: unknown;
    try {
      await parseJsonBody(req, { maxBytes: bytes - 1 });
    } catch (err) {
      caught = err;
    }

    const res = handleApiError(caught);
    expect(res.status).toBe(413);
    const json = await res.json();
    expect(json.error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(JSON.stringify(json)).not.toContain("TOP_SECRET_VALUE_SHOULD_NOT_LEAK");
  });

  it("enforces byte limits even when Content-Length is missing, forged small, or malformed", async () => {
    const oversized = JSON.stringify({ data: "x".repeat(200) });

    // Missing Content-Length
    const reqMissing = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversized,
    });
    await expect(parseJsonBody(reqMissing, { maxBytes: 100 })).rejects.toThrow(
      /exceeds maximum allowed size/
    );

    // Forged small Content-Length (10 bytes claimed, >200 bytes sent)
    const reqForged = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-length": "10", "content-type": "application/json" },
      body: oversized,
    });
    await expect(parseJsonBody(reqForged, { maxBytes: 100 })).rejects.toThrow(
      /exceeds maximum allowed size/
    );

    // Malformed Content-Length with valid body under limit still parses safely
    const reqMalformedHeader = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-length": "not-a-number", "content-type": "application/json" },
      body: JSON.stringify({ ok: true }),
    });
    await expect(parseJsonBody(reqMalformedHeader, { maxBytes: 100 })).resolves.toEqual({
      ok: true,
    });
  });

  it("measures actual UTF-8 bytes rather than JS UTF-16 string length", async () => {
    // Each 4-byte emoji is 2 UTF-16 code units in JS, 4 bytes in UTF-8
    const multibyte = JSON.stringify({ emoji: "🔐🔐🔐🔐🔐" }); // 5 emojis = 20 UTF-8 bytes + JSON wrapper = 32 bytes
    const utf8Bytes = Buffer.byteLength(multibyte, "utf8");
    expect(utf8Bytes).toBeGreaterThan(multibyte.length);

    const req = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: multibyte,
    });
    // Limit between JS char length and UTF-8 byte length MUST reject
    await expect(parseJsonBody(req, { maxBytes: multibyte.length })).rejects.toThrow(
      /exceeds maximum allowed size/
    );
  });

  it("cancels chunked ReadableStream early without buffering unbounded chunks", async () => {
    let chunksPulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(new Uint8Array(64).fill(97)); // 64 bytes of 'a'
        if (chunksPulled >= 100) {
          controller.close();
        }
      },
    });

    const req = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    });

    await expect(parseJsonBody(req, { maxBytes: 128 })).rejects.toThrow(
      /exceeds maximum allowed size/
    );
    // Should abort at chunk 3 (192 bytes > 128 bytes), well before 100 chunks
    expect(chunksPulled).toBeLessThanOrEqual(4);
  });

  it("rejects malformed JSON (400), unsupported content-type (415), and handles empty bodies safely", async () => {
    const reqMalformed = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{ invalid json",
    });
    let err400: unknown;
    try {
      await parseJsonBody(reqMalformed);
    } catch (e) {
      err400 = e;
    }
    expect(handleApiError(err400).status).toBe(400);

    const reqXml = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
      headers: { "content-type": "application/xml" },
      body: "<root/>",
    });
    let err415: unknown;
    try {
      await parseJsonBody(reqXml);
    } catch (e) {
      err415 = e;
    }
    expect(handleApiError(err415).status).toBe(415);

    const reqEmptyRequired = new NextRequest("http://localhost:3000/api/v1/actions/execute", {
      method: "POST",
    });
    await expect(parseJsonBody(reqEmptyRequired)).rejects.toThrow(/valid JSON/);

    const reqEmptyOptional = new NextRequest("http://localhost:3000/api/v1/approvals/1/approve", {
      method: "POST",
    });
    await expect(parseOptionalJsonBody(reqEmptyOptional)).resolves.toEqual({});

    expect(DEFAULT_MAX_JSON_BODY_BYTES).toBe(262_144);
  });
});

describe("F-04 — Rate-limiter and gateway module singletons", () => {
  it("returns identical module singleton instances across repeated calls", () => {
    expect(getActionGateway()).toBe(getActionGateway());
    expect(getRiskAndExplanationService()).toBe(getRiskAndExplanationService());
    expect(getArenaService()).toBe(getArenaService());
  });
});

describe("F-05 — HTTP security headers configuration", () => {
  it("configures mandatory security headers and disables X-Powered-By", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    const globalRule = rules.find((r) => r.source === "/(.*)");
    expect(globalRule).toBeDefined();

    const map = new Map(globalRule!.headers.map((h) => [h.key, h.value]));
    expect(map.get("X-Frame-Options")).toBe("DENY");
    expect(map.get("X-Content-Type-Options")).toBe("nosniff");
    expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("Permissions-Policy")).toContain("camera=()");
    expect(map.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
  });
});

describe("F-07 — Authentication endpoint rate limiting", () => {
  beforeEach(() => {
    resetAuthRateLimitStore();
  });

  it("enforces per-IP per-bucket threshold, returns 429 with Retry-After, and resets after 60s", () => {
    const t0 = 1_700_000_000_000;
    const mkReq = (ip: string) =>
      new NextRequest("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
      });

    for (let i = 0; i < 3; i += 1) {
      expect(() => enforceAuthRateLimit(mkReq("203.0.113.10"), "login", 3, t0 + i * 100)).not.toThrow();
    }

    // 4th attempt exceeds threshold
    let caught: unknown;
    try {
      enforceAuthRateLimit(mkReq("203.0.113.10"), "login", 3, t0 + 500);
    } catch (e) {
      caught = e;
    }
    const res = handleApiError(caught);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    // Separate IP or separate bucket is isolated
    expect(() => enforceAuthRateLimit(mkReq("203.0.113.11"), "login", 3, t0 + 500)).not.toThrow();
    expect(() => enforceAuthRateLimit(mkReq("203.0.113.10"), "register", 3, t0 + 500)).not.toThrow();

    // After 60s window expires, attempts are allowed again
    expect(() => enforceAuthRateLimit(mkReq("203.0.113.10"), "login", 3, t0 + 61_000)).not.toThrow();
  });
});
