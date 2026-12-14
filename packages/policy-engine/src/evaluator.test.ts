import { describe, expect, it } from "vitest";
import { evaluatePolicies, type VersionedPolicy } from "./evaluator";

const samplePolicy: VersionedPolicy = {
  policyId: "pol-1",
  policyVersionId: "polv-1",
  document: {
    version: "1.0",
    defaultEffect: "DENY",
    rules: [
      {
        id: "allow-payments",
        name: "Allow payments",
        effect: "ALLOW",
        priority: 100,
        tools: ["payments.transfer"],
        conditions: [{ field: "params.amount", operator: "lte", value: 1000 }],
        reason: "Low-value simulated payment allowed.",
      },
      {
        id: "approve-high-value",
        name: "Require approval for high-value payments",
        effect: "REQUIRE_APPROVAL",
        priority: 200,
        tools: ["payments.transfer"],
        conditions: [{ field: "params.amount", operator: "gt", value: 1000 }],
        reason: "Simulated payments above $1,000 require human approval.",
      },
      {
        id: "deny-db-delete",
        name: "Block database deletion",
        effect: "DENY",
        priority: 500,
        tools: ["db.delete_records"],
        conditions: [],
        reason: "Destructive database deletions are unconditionally forbidden.",
      },
    ],
  },
};

describe("evaluatePolicies", () => {
  it("denies by default when no rule matches", () => {
    const result = evaluatePolicies([samplePolicy], {
      agentId: "agent-1",
      agentRoles: ["finance"],
      toolSlug: "unknown.tool",
      toolCategory: "INTERNAL_API",
      parameters: {},
    });

    expect(result.decision).toBe("DENY");
    expect(result.defaultDenied).toBe(true);
  });

  it("ensures explicit DENY always beats ALLOW regardless of priority", () => {
    const conflictingPolicy: VersionedPolicy = {
      policyId: "pol-2",
      policyVersionId: "polv-2",
      document: {
        version: "1.0",
        defaultEffect: "DENY",
        rules: [
          {
            id: "allow-high-prio",
            name: "Allow wildcard",
            effect: "ALLOW",
            priority: 999,
            tools: ["*"],
            conditions: [],
            reason: "Wildcard allow",
          },
          {
            id: "deny-low-prio",
            name: "Deny DB delete",
            effect: "DENY",
            priority: 1,
            tools: ["db.delete_records"],
            conditions: [],
            reason: "Explicit deny wins",
          },
        ],
      },
    };

    const result = evaluatePolicies([conflictingPolicy], {
      agentId: "agent-1",
      agentRoles: [],
      toolSlug: "db.delete_records",
      toolCategory: "DATABASE",
      parameters: {},
    });

    expect(result.decision).toBe("DENY");
    expect(result.winningRule?.ruleId).toBe("deny-low-prio");
  });

  it("returns REQUIRE_APPROVAL for high-value payments", () => {
    const result = evaluatePolicies([samplePolicy], {
      agentId: "agent-1",
      agentRoles: ["finance"],
      toolSlug: "payments.transfer",
      toolCategory: "FINANCE",
      parameters: { amount: 25000 },
    });

    expect(result.decision).toBe("REQUIRE_APPROVAL");
    expect(result.winningRule?.ruleId).toBe("approve-high-value");
  });
});
