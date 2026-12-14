import { z } from "zod";
import { PolicyDecisionSchema } from "@mandate/shared-types";

export const MAX_POLICY_DOCUMENT_BYTES = 131_072; // 128 KB
export const MAX_POLICY_JSON_DEPTH = 10;
export const MAX_POLICY_RULES = 200;
export const MAX_CONDITIONS_PER_RULE = 50;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const FieldPathSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_.-]+$/, "Condition field path contains invalid characters")
  .refine(
    (path) => !path.split(".").some((segment) => FORBIDDEN_KEYS.has(segment)),
    "Condition field path contains forbidden prototype property"
  );

const PrimitiveOperandSchema = z.union([z.string().max(500), z.number().finite(), z.boolean()]);
const NullablePrimitiveOperandSchema = z.union([PrimitiveOperandSchema, z.null()]);

export const PolicyConditionSchema = z.discriminatedUnion("operator", [
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("equals"),
      value: NullablePrimitiveOperandSchema,
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("not_equals"),
      value: NullablePrimitiveOperandSchema,
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("in"),
      value: z.array(PrimitiveOperandSchema).min(1).max(100),
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("not_in"),
      value: z.array(PrimitiveOperandSchema).min(1).max(100),
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("greater_than"),
      value: z.number().finite(),
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("greater_than_or_equal"),
      value: z.number().finite(),
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("less_than"),
      value: z.number().finite(),
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("less_than_or_equal"),
      value: z.number().finite(),
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("contains"),
      value: PrimitiveOperandSchema,
    })
    .strict(),
  z
    .object({
      field: FieldPathSchema,
      operator: z.literal("exists"),
      value: z.boolean().default(true),
    })
    .strict(),
]);

export type PolicyCondition = z.infer<typeof PolicyConditionSchema>;
export type PolicyOperator = PolicyCondition["operator"];

const IdentifierPattern = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_.:/*-]+$/, "Identifier contains invalid characters");

export const PolicyRuleSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, "Rule ID must be alphanumeric with hyphens or underscores"),
    name: z.string().trim().min(1).max(160),
    description: z.string().max(500).optional(),
    effect: PolicyDecisionSchema,
    priority: z.number().int().min(0).max(10000).default(100),
    enabled: z.boolean().default(true),
    agentIds: z.array(IdentifierPattern).max(100).optional(),
    agentRoles: z.array(IdentifierPattern).max(50).optional(),
    tools: z.array(IdentifierPattern).min(1).max(100),
    actions: z.array(IdentifierPattern).max(100).optional(),
    resources: z.array(IdentifierPattern).max(100).optional(),
    conditions: z.array(PolicyConditionSchema).max(MAX_CONDITIONS_PER_RULE).default([]),
    explanation: z.string().trim().min(1).max(500).optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

export const PolicyDocumentSchema = z
  .object({
    version: z.literal("1.0"),
    defaultEffect: z.literal("DENY").default("DENY"),
    rules: z.array(PolicyRuleSchema).min(1).max(MAX_POLICY_RULES),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const seen = new Set<string>();
    doc.rules.forEach((rule, index) => {
      if (seen.has(rule.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate rule ID '${rule.id}'`,
          path: ["rules", index, "id"],
        });
      }
      seen.add(rule.id);
    });
  });

export type PolicyDocument = z.infer<typeof PolicyDocumentSchema>;

export interface PolicyValidationResult {
  valid: boolean;
  document?: PolicyDocument;
  errors: string[];
}

function inspectRawSafety(value: unknown, depth: number, errors: string[]): void {
  if (depth > MAX_POLICY_JSON_DEPTH) {
    errors.push(`Policy document exceeds maximum nesting depth (${MAX_POLICY_JSON_DEPTH})`);
    return;
  }
  if (value === null || value === undefined || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      inspectRawSafety(item, depth + 1, errors);
      if (errors.length > 0) return;
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      errors.push(`Prototype pollution key '${key}' is forbidden in policy documents`);
      return;
    }
    inspectRawSafety(obj[key], depth + 1, errors);
    if (errors.length > 0) return;
  }
}

/**
 * Validates any raw policy document against size limits, nesting depth,
 * prototype-pollution guards, and strict Zod rule schemas.
 */
export function validatePolicyDocument(raw: unknown): PolicyValidationResult {
  const safetyErrors: string[] = [];

  if (raw === null || raw === undefined || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, errors: ["Policy document must be a JSON object"] };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return { valid: false, errors: ["Policy document is not serializable JSON"] };
  }

  if (Buffer.byteLength(serialized, "utf8") > MAX_POLICY_DOCUMENT_BYTES) {
    return {
      valid: false,
      errors: [`Policy document exceeds maximum size of ${MAX_POLICY_DOCUMENT_BYTES} bytes`],
    };
  }

  inspectRawSafety(raw, 0, safetyErrors);
  if (safetyErrors.length > 0) {
    return { valid: false, errors: safetyErrors };
  }

  const parsed = PolicyDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => {
      const loc = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${loc}${issue.message}`;
    });
    return { valid: false, errors };
  }

  return {
    valid: true,
    document: parsed.data,
    errors: [],
  };
}

export interface PolicyEvaluationInput {
  organizationId?: string;
  agentId: string;
  agentRoles: string[];
  toolSlug: string;
  toolCategory?: string;
  action?: string;
  resource?: string;
  parameters: Record<string, unknown>;
  context?: Record<string, unknown>;
  riskScore?: number;
}

export interface MatchedRuleResult {
  policyId: string;
  policyVersionId: string;
  versionNumber: number;
  ruleId: string;
  ruleName: string;
  effect: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  priority: number;
  explanation: string;
  reason: string;
}

export interface PolicyEvaluationTraceEntry {
  policyId: string;
  policyVersionId: string;
  versionNumber: number;
  ruleId: string;
  ruleName: string;
  effect: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  priority: number;
  outcome: "MATCHED" | "SKIPPED_DISABLED" | "SKIPPED_INACTIVE_POLICY" | "NO_MATCH";
}

export type PrecedenceOutcome =
  | "EXPLICIT_DENY"
  | "REQUIRE_APPROVAL"
  | "EXPLICIT_ALLOW"
  | "DEFAULT_DENY";

export interface PolicyEvaluationOutput {
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  policyId: string | null;
  policyVersionId: string | null;
  policyVersionNumber: number | null;
  matchedRuleIds: string[];
  matchedRules: MatchedRuleResult[];
  winningRule: MatchedRuleResult | null;
  explanation: string;
  reason: string;
  defaultDenied: boolean;
  evaluatedAt: string;
  precedenceApplied: PrecedenceOutcome;
  contextHash: string;
  trace: PolicyEvaluationTraceEntry[];
}
