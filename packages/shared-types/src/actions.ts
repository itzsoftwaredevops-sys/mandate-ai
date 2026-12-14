import { z } from "zod";

export const MAX_ACTION_PAYLOAD_BYTES = 65_536; // 64 KB
export const MAX_ACTION_PAYLOAD_DEPTH = 10;

const FORBIDDEN_JSON_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const GatewayActionLifecycleStatusSchema = z.enum([
  "RECEIVED",
  "VALIDATING",
  "EVALUATING",
  "DENIED",
  "REQUIRES_APPROVAL",
  "EXECUTING",
  "EXECUTED",
  "FAILED",
]);
export type GatewayActionLifecycleStatus = z.infer<typeof GatewayActionLifecycleStatusSchema>;

export const GatewayActionRequestSchema = z
  .object({
    toolSlug: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-z0-9._-]+$/i, "Invalid tool identifier"),
    action: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-z0-9._:-]+$/i, "Invalid action identifier")
      .default("execute"),
    input: z.record(z.string(), z.unknown()).default({}),
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .regex(/^[a-zA-Z0-9._:-]+$/, "Idempotency key contains invalid characters"),
    approvalId: z.string().trim().min(1).max(128).optional(),
    correlationId: z.string().trim().min(1).max(128).optional(),
    resource: z.string().trim().min(1).max(256).optional(),
    context: z
      .object({
        sessionId: z.string().max(128).optional(),
        traceId: z.string().max(128).optional(),
        reason: z.string().max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type GatewayActionRequest = z.infer<typeof GatewayActionRequestSchema>;

export const GatewayEvaluateActionRequestSchema = z
  .object({
    toolSlug: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-z0-9._-]+$/i, "Invalid tool identifier"),
    action: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-z0-9._:-]+$/i, "Invalid action identifier")
      .default("execute"),
    input: z.record(z.string(), z.unknown()).default({}),
    correlationId: z.string().trim().min(1).max(128).optional(),
    resource: z.string().trim().min(1).max(256).optional(),
    context: z
      .object({
        sessionId: z.string().max(128).optional(),
        traceId: z.string().max(128).optional(),
        reason: z.string().max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type GatewayEvaluateActionRequest = z.infer<typeof GatewayEvaluateActionRequestSchema>;

function inspectJsonSafety(value: unknown, depth: number, errors: string[]): void {
  if (depth > MAX_ACTION_PAYLOAD_DEPTH) {
    errors.push(`Payload exceeds maximum nesting depth (${MAX_ACTION_PAYLOAD_DEPTH})`);
    return;
  }
  if (value === null || value === undefined) return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      errors.push("Payload contains non-finite numeric value");
    }
    return;
  }
  if (typeof value === "string" || typeof value === "boolean") return;
  if (Array.isArray(value)) {
    for (const item of value) {
      inspectJsonSafety(item, depth + 1, errors);
      if (errors.length > 0) return;
    }
    return;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (FORBIDDEN_JSON_KEYS.has(key)) {
        errors.push(`Prototype pollution key '${key}' is forbidden in action payloads`);
        return;
      }
      inspectJsonSafety(obj[key], depth + 1, errors);
      if (errors.length > 0) return;
    }
    return;
  }
  errors.push(`Unsupported JSON value type: ${typeof value}`);
}

export function validateSafeJsonPayload(
  payload: unknown,
  maxBytes: number = MAX_ACTION_PAYLOAD_BYTES
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (payload === null || payload === undefined || typeof payload !== "object") {
    return { valid: false, errors: ["Payload must be a JSON object"] };
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return { valid: false, errors: ["Payload is not serializable JSON"] };
  }
  if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
    return { valid: false, errors: [`Payload exceeds maximum size of ${maxBytes} bytes`] };
  }
  inspectJsonSafety(payload, 0, errors);
  return { valid: errors.length === 0, errors };
}
