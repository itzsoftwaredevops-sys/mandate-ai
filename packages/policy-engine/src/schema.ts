import { z } from "zod";
import { PolicyDecisionSchema } from "@mandate/shared-types";

export const PolicyOperatorSchema = z.enum([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "exists",
]);
export type PolicyOperator = z.infer<typeof PolicyOperatorSchema>;

export const PolicyConditionSchema = z.object({
  field: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_.-]+$/),
  operator: PolicyOperatorSchema,
  value: z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(z.union([z.string(), z.number(), z.boolean()])),
    z.null(),
  ]).optional(),
});
export type PolicyCondition = z.infer<typeof PolicyConditionSchema>;

export const PolicyRuleSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(160),
  description: z.string().max(500).optional(),
  effect: PolicyDecisionSchema,
  priority: z.number().int().min(0).max(10000).default(100),
  tools: z.array(z.string().min(1)).min(1),
  conditions: z.array(PolicyConditionSchema).default([]),
  reason: z.string().min(1).max(500),
});
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

export const PolicyDocumentSchema = z.object({
  version: z.literal("1.0"),
  defaultEffect: z.literal("DENY").default("DENY"),
  rules: z.array(PolicyRuleSchema).min(1),
});
export type PolicyDocument = z.infer<typeof PolicyDocumentSchema>;

export interface PolicyEvaluationInput {
  agentId: string;
  agentRoles: string[];
  toolSlug: string;
  toolCategory: string;
  parameters: Record<string, unknown>;
  context?: Record<string, unknown>;
}

export interface MatchedRuleResult {
  policyId: string;
  policyVersionId: string;
  ruleId: string;
  ruleName: string;
  effect: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  priority: number;
  reason: string;
}

export interface PolicyEvaluationOutput {
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  matchedRules: MatchedRuleResult[];
  winningRule: MatchedRuleResult | null;
  reason: string;
  defaultDenied: boolean;
}
