import { hashCanonicalPayload } from "@mandate/shared-types";
import {
  type MatchedRuleResult,
  type PolicyCondition,
  type PolicyDocument,
  type PolicyEvaluationInput,
  type PolicyEvaluationOutput,
  type PolicyEvaluationTraceEntry,
  validatePolicyDocument,
} from "./schema";

export interface VersionedPolicy {
  policyId: string;
  policyStatus?: "DRAFT" | "ACTIVE" | "ARCHIVED";
  policyVersionId: string;
  versionNumber?: number;
  versionStatus?: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  isActive?: boolean;
  document: PolicyDocument;
}

export interface EvaluatePoliciesOptions {
  evaluatedAtIso?: string;
}

const FORBIDDEN_PATH_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function resolvePath(root: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = root;
  for (const part of parts) {
    if (FORBIDDEN_PATH_SEGMENTS.has(part)) {
      return undefined;
    }
    if (current === null || current === undefined || typeof current !== "object") {
      return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(current, part)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function evaluateCondition(condition: PolicyCondition, scope: Record<string, unknown>): boolean {
  const actual = resolvePath(scope, condition.field);

  switch (condition.operator) {
    case "exists":
      return condition.value === false ? actual === undefined : actual !== undefined;
    case "equals":
      return actual === condition.value;
    case "not_equals":
      return actual !== condition.value;
    case "greater_than":
      return typeof actual === "number" && Number.isFinite(actual) && actual > condition.value;
    case "greater_than_or_equal":
      return typeof actual === "number" && Number.isFinite(actual) && actual >= condition.value;
    case "less_than":
      return typeof actual === "number" && Number.isFinite(actual) && actual < condition.value;
    case "less_than_or_equal":
      return typeof actual === "number" && Number.isFinite(actual) && actual <= condition.value;
    case "in":
      return (
        (typeof actual === "string" || typeof actual === "number" || typeof actual === "boolean") &&
        condition.value.includes(actual)
      );
    case "not_in":
      return (
        (typeof actual === "string" || typeof actual === "number" || typeof actual === "boolean") &&
        !condition.value.includes(actual)
      );
    case "contains":
      if (typeof actual === "string" && typeof condition.value === "string") {
        return actual.toLowerCase().includes(condition.value.toLowerCase());
      }
      if (Array.isArray(actual)) {
        return actual.includes(condition.value);
      }
      return false;
    default:
      return false;
  }
}

function matchesPattern(patterns: string[], candidate: string): boolean {
  return patterns.some((pattern) => {
    if (pattern === "*") return true;
    if (pattern.endsWith(".*")) {
      return candidate.startsWith(pattern.slice(0, -1));
    }
    if (pattern.endsWith(":*")) {
      return candidate.startsWith(pattern.slice(0, -1));
    }
    return pattern === candidate;
  });
}

function isPolicyEligible(vp: VersionedPolicy): boolean {
  const policyStatus = vp.policyStatus ?? "ACTIVE";
  const versionStatus = vp.versionStatus ?? "PUBLISHED";
  const isActive = vp.isActive ?? true;
  return policyStatus === "ACTIVE" && versionStatus === "PUBLISHED" && isActive;
}

/**
 * Pure, deterministic policy evaluator.
 *
 * Security Precedence Invariants:
 * 1. Unpublished or inactive policy versions cannot authorize actions.
 * 2. Disabled rules are ignored.
 * 3. Explicit DENY always overrides REQUIRE_APPROVAL and ALLOW regardless of priority.
 * 4. REQUIRE_APPROVAL always overrides ALLOW regardless of priority.
 * 5. ALLOW applies only when >= 1 applicable ALLOW rule matches and no DENY/REQUIRE_APPROVAL applies.
 * 6. No matching rule results in DENY (deny-by-default).
 */
export function evaluatePolicies(
  policies: VersionedPolicy[],
  input: PolicyEvaluationInput,
  options: EvaluatePoliciesOptions = {}
): PolicyEvaluationOutput {
  const evaluatedAt = options.evaluatedAtIso ?? new Date().toISOString();
  const contextHash = hashCanonicalPayload({
    organizationId: input.organizationId ?? null,
    agentId: input.agentId,
    agentRoles: [...input.agentRoles].sort(),
    toolSlug: input.toolSlug,
    toolCategory: input.toolCategory ?? null,
    action: input.action ?? null,
    resource: input.resource ?? null,
    parameters: input.parameters,
    context: input.context ?? {},
    riskScore: input.riskScore ?? null,
  });

  const scope: Record<string, unknown> = {
    agent: {
      id: input.agentId,
      roles: input.agentRoles,
    },
    tool: {
      slug: input.toolSlug,
      category: input.toolCategory ?? null,
    },
    action: input.action ?? null,
    resource: input.resource ?? null,
    params: input.parameters,
    context: input.context ?? {},
    risk: {
      score: input.riskScore ?? null,
    },
  };

  const sortedPolicies = [...policies].sort((a, b) => {
    if (a.policyId !== b.policyId) return a.policyId < b.policyId ? -1 : 1;
    return a.policyVersionId < b.policyVersionId ? -1 : a.policyVersionId > b.policyVersionId ? 1 : 0;
  });

  const matchedRules: MatchedRuleResult[] = [];
  const trace: PolicyEvaluationTraceEntry[] = [];

  for (const vp of sortedPolicies) {
    const versionNumber = vp.versionNumber ?? 1;
    const validation = validatePolicyDocument(vp.document);
    if (!validation.valid || !validation.document) {
      throw new Error(`Invalid policy document in ${vp.policyId}: ${validation.errors.join("; ")}`);
    }

    const sortedRules = [...validation.document.rules].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    if (!isPolicyEligible(vp)) {
      for (const rule of sortedRules) {
        trace.push({
          policyId: vp.policyId,
          policyVersionId: vp.policyVersionId,
          versionNumber,
          ruleId: rule.id,
          ruleName: rule.name,
          effect: rule.effect,
          priority: rule.priority,
          outcome: "SKIPPED_INACTIVE_POLICY",
        });
      }
      continue;
    }

    for (const rule of sortedRules) {
      if (!rule.enabled) {
        trace.push({
          policyId: vp.policyId,
          policyVersionId: vp.policyVersionId,
          versionNumber,
          ruleId: rule.id,
          ruleName: rule.name,
          effect: rule.effect,
          priority: rule.priority,
          outcome: "SKIPPED_DISABLED",
        });
        continue;
      }

      const agentIdMatches =
        !rule.agentIds || rule.agentIds.length === 0 || matchesPattern(rule.agentIds, input.agentId);
      const agentRoleMatches =
        !rule.agentRoles ||
        rule.agentRoles.length === 0 ||
        input.agentRoles.some((role) => matchesPattern(rule.agentRoles!, role));
      const toolMatches = matchesPattern(rule.tools, input.toolSlug);
      const actionMatches =
        !rule.actions ||
        rule.actions.length === 0 ||
        (typeof input.action === "string" && matchesPattern(rule.actions, input.action));
      const resourceMatches =
        !rule.resources ||
        rule.resources.length === 0 ||
        (typeof input.resource === "string" && matchesPattern(rule.resources, input.resource));

      const conditionsMatch =
        agentIdMatches &&
        agentRoleMatches &&
        toolMatches &&
        actionMatches &&
        resourceMatches &&
        rule.conditions.every((cond) => evaluateCondition(cond, scope));

      if (!conditionsMatch) {
        trace.push({
          policyId: vp.policyId,
          policyVersionId: vp.policyVersionId,
          versionNumber,
          ruleId: rule.id,
          ruleName: rule.name,
          effect: rule.effect,
          priority: rule.priority,
          outcome: "NO_MATCH",
        });
        continue;
      }

      const explanation = rule.explanation ?? rule.reason ?? rule.name;
      trace.push({
        policyId: vp.policyId,
        policyVersionId: vp.policyVersionId,
        versionNumber,
        ruleId: rule.id,
        ruleName: rule.name,
        effect: rule.effect,
        priority: rule.priority,
        outcome: "MATCHED",
      });
      matchedRules.push({
        policyId: vp.policyId,
        policyVersionId: vp.policyVersionId,
        versionNumber,
        ruleId: rule.id,
        ruleName: rule.name,
        effect: rule.effect,
        priority: rule.priority,
        explanation,
        reason: explanation,
      });
    }
  }

  const byDeterministicOrder = (a: MatchedRuleResult, b: MatchedRuleResult) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (a.policyId !== b.policyId) return a.policyId < b.policyId ? -1 : 1;
    return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0;
  };

  const matchedRuleIds = matchedRules.map((r) => r.ruleId);

  const denies = matchedRules.filter((r) => r.effect === "DENY").sort(byDeterministicOrder);
  if (denies[0]) {
    return {
      decision: "DENY",
      policyId: denies[0].policyId,
      policyVersionId: denies[0].policyVersionId,
      policyVersionNumber: denies[0].versionNumber,
      matchedRuleIds,
      matchedRules,
      winningRule: denies[0],
      explanation: denies[0].explanation,
      reason: denies[0].explanation,
      defaultDenied: false,
      evaluatedAt,
      precedenceApplied: "EXPLICIT_DENY",
      contextHash,
      trace,
    };
  }

  const approvals = matchedRules
    .filter((r) => r.effect === "REQUIRE_APPROVAL")
    .sort(byDeterministicOrder);
  if (approvals[0]) {
    return {
      decision: "REQUIRE_APPROVAL",
      policyId: approvals[0].policyId,
      policyVersionId: approvals[0].policyVersionId,
      policyVersionNumber: approvals[0].versionNumber,
      matchedRuleIds,
      matchedRules,
      winningRule: approvals[0],
      explanation: approvals[0].explanation,
      reason: approvals[0].explanation,
      defaultDenied: false,
      evaluatedAt,
      precedenceApplied: "REQUIRE_APPROVAL",
      contextHash,
      trace,
    };
  }

  const allows = matchedRules.filter((r) => r.effect === "ALLOW").sort(byDeterministicOrder);
  if (allows[0]) {
    return {
      decision: "ALLOW",
      policyId: allows[0].policyId,
      policyVersionId: allows[0].policyVersionId,
      policyVersionNumber: allows[0].versionNumber,
      matchedRuleIds,
      matchedRules,
      winningRule: allows[0],
      explanation: allows[0].explanation,
      reason: allows[0].explanation,
      defaultDenied: false,
      evaluatedAt,
      precedenceApplied: "EXPLICIT_ALLOW",
      contextHash,
      trace,
    };
  }

  const defaultReason =
    "Denied by default: no active published policy rule explicitly authorized this action.";
  return {
    decision: "DENY",
    policyId: null,
    policyVersionId: null,
    policyVersionNumber: null,
    matchedRuleIds: [],
    matchedRules: [],
    winningRule: null,
    explanation: defaultReason,
    reason: defaultReason,
    defaultDenied: true,
    evaluatedAt,
    precedenceApplied: "DEFAULT_DENY",
    contextHash,
    trace,
  };
}
