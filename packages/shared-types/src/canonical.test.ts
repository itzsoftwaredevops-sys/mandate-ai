import { describe, expect, it } from "vitest";
import { canonicalizeJson, hashCanonicalPayload } from "./canonical";

describe("canonicalizeJson and hashCanonicalPayload", () => {
  it("produces identical canonical output regardless of key order", () => {
    const a = { amount: 5000, currency: "USD", nested: { b: 2, a: 1 } };
    const b = { nested: { a: 1, b: 2 }, currency: "USD", amount: 5000 };

    expect(canonicalizeJson(a)).toBe(canonicalizeJson(b));
    expect(hashCanonicalPayload(a)).toBe(hashCanonicalPayload(b));
  });

  it("produces a different hash when a single payload field changes", () => {
    const original = { amount: 500, recipient: "vendor-1" };
    const tampered = { amount: 50000, recipient: "vendor-1" };

    expect(hashCanonicalPayload(original)).not.toBe(hashCanonicalPayload(tampered));
  });
});
