import { createHash } from "node:crypto";

/**
 * Deterministic canonical JSON serialization with lexicographically sorted object keys.
 * Used for payload hashing, approval binding, and tamper-evident audit chains.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (typeof value === "boolean" || typeof value === "number") {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error("Cannot canonicalize non-finite number");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const serialized = entries.map(
      ([key, val]) => `${JSON.stringify(key)}:${canonicalizeJson(val)}`
    );
    return `{${serialized.join(",")}}`;
  }
  throw new Error(`Unsupported value type for canonical JSON: ${typeof value}`);
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function hashCanonicalPayload(payload: unknown): string {
  return sha256Hex(canonicalizeJson(payload));
}
