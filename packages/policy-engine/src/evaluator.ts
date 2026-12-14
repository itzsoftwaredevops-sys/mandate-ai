import {
  type MatchedRuleResult,
  type PolicyCondition,
  type PolicyDocument,
  PolicyDocumentSchema,
  type PolicyEvaluationInput,
  type PolicyEvaluationOutput,
} from "./schema";

export interface VersionedPolicy {
  policyId: string;
  policyVersionId: string;
  document: PolicyDocument;
}

function resolvePath(root: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = root;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== "object") {
      return undefined;
    }
    if (part === "__proto__" || part === "constructor" || part === "prototype") {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function evaluateCondition(condition: PolicyCondition, scope: Record<string, unknown>): boolean {
  const actual = resolvePath(scope, condition.field);
  const expected = condition.value;

  switch (condition.operator) {
    case "exists":
      return expected === false ? actual === undefined : actual !== undefined;
    case "eq":
      return actual === expected;
    case "neq":
      return actual !== expected;
    case "gt":
      return typeof actual === "number" && typeof expected === "number" && actual > expected;
    case "gte":
      return typeof actual === "number" && typeof expected === "number" && actual >= expected;
    case "lt":
      return typeof actual === "number" && typeof expected === "number" && actual < expected;
    case "lte":
      return typeof actual === "number" && typeof expected === "number" && actual <= expected;
    case "in":
      return Array.isArray(expected) && expected.includes(actual as string | number | boolean);
    case "not_in":
      return Array.isArray(expected) && !expected.includes(actual as string | number | boolean);
    case "contains":
      if (typeof actual === "string" && typeof expected === "string") {
        return actual.toLowerCase().includes(expected.toLowerCase());
      }
      if (Array.isArray(actual)) {
        return actual.includes(expected);
      }
      return false;
    case "starts_with":
      return typeof actual === "string" && typeof expected === "string" && actual.startsWith(expected);
    default:
      return false;
  }
}

function matchesTool(ruleTools: string[], toolSlug: string): boolean {
  return ruleTools.some((pattern) => {
    if (pattern === "*") return true;
    if (pattern.endsWith(".*")) {
      return toolSlug.startsWith(pattern.slice(0, -1));
    }
    return pattern === toolSlug;
  });
}

/**
 * Deterministic policy evaluator.
 * Precedence invariants:
 * 1. Explicit DENY always wins over REQUIRE_APPROVAL and ALLOW.
 * 2. REQUIRE_APPROVAL wins over ALLOW.
 * 3. Default deny when no rules match.
 */
export function evaluatePolicies(
  policies: VersionedPolicy[],
  input: PolicyEvaluationInput
): PolicyEvaluationOutput {
  const scope: Record<string, unknown> = {
    agent: {
      id: input.agentId,
      roles: input.agentRoles,
    },
    tool: {
      slug: input.toolSlug,
      category: input.toolCategory,
    },
    params: input.parameters,
    context: input.context ?? {},
  };

  const matchedRules: MatchedRuleResult[] = [];

  for (const vp of policies) {
    const parsed = PolicyDocumentSchema.parse(vp.document);
    for (const rule of parsed.rules) {
      if (!matchesTool(rule.tools, input.toolSlug)) {
        continue;
      }
      const allConditionsMatch = rule.conditions.every((cond) => evaluateCondition(cond, scope));
      if (allConditionsMatch) {
        matchedRules.push({
          policyId: vp.policyId,
          policyVersionId: vp.policyVersionId,
          ruleId: rule.id,
          ruleName: rule.name,
          effect: rule.effect,
          priority: rule.priority,
          reason: rule.reason,
        });
      }
    }
  }

  if (matchedRules.length === 0) {
    return {
      decision: "DENY",
      matchedRules: [],
      winningRule: null,
      reason: "Denied by default: no active policy rule explicitly authorized this action.",
      defaultDenied: true,
    };
  }

  const byPriorityDesc = (a: MatchedRuleResult, b: MatchedRuleResult) => b.priority - a.priority;

  const denies = matchedRules.filter((r) => r.effect === "DENY").sort(byPriorityDesc);
  if (denies[0]) {
    return {
      decision: "DENY",
      matchedRules,
      winningRule: denies[0],
      reason: denies[0].reason,
      defaultDenied: false,
    };
  }

  const approvals = matchedRules.filter((r) => r.effect === "REQUIRE_APPROVAL").sort(byPriorityDesc);
  if (approvals[0]) {
    return {
      decision: "REQUIRE_APPROVAL",
      matchedRules,
      winningRule: approvals[0],
      reason: approvals[0].reason,
      defaultDenied: false,
    };
  }

  const allows = matchedRules.filter((r) => r.effect === "ALLOW").sort(byPriorityDesc);
  if (allows[0]) {
    return {
      decision: "ALLOW",
      matchedRules,
      winningRule: allows[0],
      reason: allows[0].reason,
      defaultDenied: false,
    };
  }

  return {
    decision: "DENY",
    matchedRules,
    winningRule: null,
    reason: "Denied by default.",
    defaultDenied: true,
  };
}
