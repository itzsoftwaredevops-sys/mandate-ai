import { describe, expect, it } from "vitest";
import { evaluatePolicies, type VersionedPolicy } from "./evaluator";
import { validatePolicyDocument, type PolicyDocument } from "./schema";

function makeActivePolicy(
  policyId: string,
  rules: PolicyDocument["rules"],
  overrides: Partial<VersionedPolicy> = {}
): VersionedPolicy {
  return {
    policyId,
    policyStatus: "ACTIVE",
    policyVersionId: `${policyId}-v1`,
    versionNumber: 1,
    versionStatus: "PUBLISHED",
    isActive: true,
    document: {
      version: "1.0",
      defaultEffect: "DENY",
      rules,
    },
    ...overrides,
  };
}

describe("Policy Engine — Phase 2 mandatory deterministic & security cases", () => {
  it("Case 1: Explicit ALLOW returns ALLOW", () => {
    const policy = makeActivePolicy("pol-allow", [
      {
        id: "allow-invoice-read",
        name: "Allow invoice status read",
        effect: "ALLOW",
        priority: 100,
        enabled: true,
        tools: ["finance.get_invoice_status"],
        conditions: [],
        explanation: "Read-only lookup allowed",
      },
    ]);

    const res = evaluatePolicies(
      [policy],
      {
        agentId: "agt-1",
        agentRoles: ["finance"],
        toolSlug: "finance.get_invoice_status",
        parameters: { invoiceId: "INV-1" },
      },
      { evaluatedAtIso: "2026-12-14T00:00:00.000Z" }
    );

    expect(res.decision).toBe("ALLOW");
    expect(res.precedenceApplied).toBe("EXPLICIT_ALLOW");
    expect(res.policyId).toBe("pol-allow");
    expect(res.policyVersionId).toBe("pol-allow-v1");
    expect(res.matchedRuleIds).toEqual(["allow-invoice-read"]);
  });

  it("Case 2: Explicit DENY returns DENY", () => {
    const policy = makeActivePolicy("pol-deny", [
      {
        id: "deny-db-delete",
        name: "Deny database deletion",
        effect: "DENY",
        priority: 100,
        enabled: true,
        tools: ["db.delete_records"],
        conditions: [],
        explanation: "Destructive DB actions forbidden",
      },
    ]);

    const res = evaluatePolicies([policy], {
      agentId: "agt-1",
      agentRoles: ["ops"],
      toolSlug: "db.delete_records",
      parameters: {},
    });

    expect(res.decision).toBe("DENY");
    expect(res.precedenceApplied).toBe("EXPLICIT_DENY");
    expect(res.defaultDenied).toBe(false);
  });

  it("Case 3: DENY overrides ALLOW even when ALLOW has higher priority", () => {
    const policy = makeActivePolicy("pol-conflict", [
      {
        id: "allow-high",
        name: "High priority wildcard allow",
        effect: "ALLOW",
        priority: 9999,
        enabled: true,
        tools: ["*"],
        conditions: [],
        explanation: "Allow all",
      },
      {
        id: "deny-low",
        name: "Low priority explicit deny",
        effect: "DENY",
        priority: 1,
        enabled: true,
        tools: ["db.delete_records"],
        conditions: [],
        explanation: "Explicit deny wins",
      },
    ]);

    const res = evaluatePolicies([policy], {
      agentId: "agt-1",
      agentRoles: [],
      toolSlug: "db.delete_records",
      parameters: {},
    });

    expect(res.decision).toBe("DENY");
    expect(res.winningRule?.ruleId).toBe("deny-low");
    expect(res.precedenceApplied).toBe("EXPLICIT_DENY");
  });

  it("Case 4: REQUIRE_APPROVAL overrides ALLOW regardless of priority", () => {
    const policy = makeActivePolicy("pol-approve", [
      {
        id: "allow-payments",
        name: "Allow payments",
        effect: "ALLOW",
        priority: 900,
        enabled: true,
        tools: ["payments.transfer"],
        conditions: [],
        explanation: "General payment allow",
      },
      {
        id: "approve-large",
        name: "Approve > $1,000",
        effect: "REQUIRE_APPROVAL",
        priority: 10,
        enabled: true,
        tools: ["payments.transfer"],
        conditions: [{ field: "params.amount", operator: "greater_than", value: 1000 }],
        explanation: "Large payment requires approval",
      },
    ]);

    const res = evaluatePolicies([policy], {
      agentId: "agt-1",
      agentRoles: ["finance"],
      toolSlug: "payments.transfer",
      parameters: { amount: 25000 },
    });

    expect(res.decision).toBe("REQUIRE_APPROVAL");
    expect(res.winningRule?.ruleId).toBe("approve-large");
    expect(res.precedenceApplied).toBe("REQUIRE_APPROVAL");
  });

  it("Case 5: DENY overrides REQUIRE_APPROVAL", () => {
    const policy = makeActivePolicy("pol-deny-over-approve", [
      {
        id: "approve-payment",
        name: "Approve high value",
        effect: "REQUIRE_APPROVAL",
        priority: 500,
        enabled: true,
        tools: ["payments.transfer"],
        conditions: [{ field: "params.amount", operator: "greater_than", value: 1000 }],
        explanation: "Needs human approval",
      },
      {
        id: "deny-sanctioned",
        name: "Block sanctioned destination",
        effect: "DENY",
        priority: 50,
        enabled: true,
        tools: ["payments.transfer"],
        conditions: [{ field: "params.recipient", operator: "contains", value: "sanctioned" }],
        explanation: "Sanctioned recipient blocked",
      },
    ]);

    const res = evaluatePolicies([policy], {
      agentId: "agt-1",
      agentRoles: ["finance"],
      toolSlug: "payments.transfer",
      parameters: { amount: 5000, recipient: "sanctioned-entity-sandbox" },
    });

    expect(res.decision).toBe("DENY");
    expect(res.winningRule?.ruleId).toBe("deny-sanctioned");
  });

  it("Case 6: No matching rule returns DENY (default deny)", () => {
    const policy = makeActivePolicy("pol-narrow", [
      {
        id: "allow-only-read",
        name: "Allow invoice read",
        effect: "ALLOW",
        priority: 100,
        enabled: true,
        tools: ["finance.get_invoice_status"],
        conditions: [],
      },
    ]);

    const res = evaluatePolicies([policy], {
      agentId: "agt-1",
      agentRoles: [],
      toolSlug: "unmatched.tool",
      parameters: {},
    });

    expect(res.decision).toBe("DENY");
    expect(res.defaultDenied).toBe(true);
    expect(res.precedenceApplied).toBe("DEFAULT_DENY");
  });

  it("Case 7: Disabled rules are ignored", () => {
    const policy = makeActivePolicy("pol-disabled", [
      {
        id: "disabled-allow",
        name: "Disabled allow rule",
        effect: "ALLOW",
        priority: 100,
        enabled: false,
        tools: ["finance.get_invoice_status"],
        conditions: [],
      },
    ]);

    const res = evaluatePolicies([policy], {
      agentId: "agt-1",
      agentRoles: [],
      toolSlug: "finance.get_invoice_status",
      parameters: {},
    });

    expect(res.decision).toBe("DENY");
    expect(res.defaultDenied).toBe(true);
    expect(res.trace[0]?.outcome).toBe("SKIPPED_DISABLED");
  });

  it("Case 8 & 9: Unpublished (DRAFT) or inactive policies cannot authorize", () => {
    const draftPolicy = makeActivePolicy(
      "pol-draft",
      [
        {
          id: "allow-all",
          name: "Allow all",
          effect: "ALLOW",
          priority: 100,
          enabled: true,
          tools: ["*"],
          conditions: [],
        },
      ],
      { versionStatus: "DRAFT", isActive: true }
    );

    const inactivePolicy = makeActivePolicy(
      "pol-inactive",
      [
        {
          id: "allow-all-inactive",
          name: "Allow all",
          effect: "ALLOW",
          priority: 100,
          enabled: true,
          tools: ["*"],
          conditions: [],
        },
      ],
      { policyStatus: "ARCHIVED", versionStatus: "PUBLISHED", isActive: false }
    );

    const resDraft = evaluatePolicies([draftPolicy], {
      agentId: "agt-1",
      agentRoles: [],
      toolSlug: "finance.get_invoice_status",
      parameters: {},
    });
    expect(resDraft.decision).toBe("DENY");
    expect(resDraft.defaultDenied).toBe(true);
    expect(resDraft.trace[0]?.outcome).toBe("SKIPPED_INACTIVE_POLICY");

    const resInactive = evaluatePolicies([inactivePolicy], {
      agentId: "agt-1",
      agentRoles: [],
      toolSlug: "finance.get_invoice_status",
      parameters: {},
    });
    expect(resInactive.decision).toBe("DENY");
    expect(resInactive.defaultDenied).toBe(true);
  });

  it("Cases 10, 11, 12, 13: Rejects unknown operator, invalid operand type, malformed policy, unexpected properties, and prototype pollution", () => {
    // Unknown operator
    const unknownOp = validatePolicyDocument({
      version: "1.0",
      defaultEffect: "DENY",
      rules: [
        {
          id: "r1",
          name: "Bad op",
          effect: "ALLOW",
          tools: ["*"],
          conditions: [{ field: "params.x", operator: "eval_js", value: "true" }],
        },
      ],
    });
    expect(unknownOp.valid).toBe(false);

    // Invalid operand type (string for greater_than)
    const badOperand = validatePolicyDocument({
      version: "1.0",
      defaultEffect: "DENY",
      rules: [
        {
          id: "r1",
          name: "Bad operand",
          effect: "ALLOW",
          tools: ["*"],
          conditions: [{ field: "params.amount", operator: "greater_than", value: "not-a-number" }],
        },
      ],
    });
    expect(badOperand.valid).toBe(false);

    // Malformed / unexpected properties
    const unexpectedProp = validatePolicyDocument({
      version: "1.0",
      defaultEffect: "DENY",
      evilScript: "process.exit(1)",
      rules: [
        {
          id: "r1",
          name: "Rule",
          effect: "ALLOW",
          tools: ["*"],
          conditions: [],
        },
      ],
    });
    expect(unexpectedProp.valid).toBe(false);

    // Prototype-pollution payload (via JSON.parse to preserve __proto__ own key)
    const protoPayload = JSON.parse(
      '{"version":"1.0","defaultEffect":"DENY","__proto__":{"polluted":true},"rules":[{"id":"r1","name":"R","effect":"ALLOW","tools":["*"],"conditions":[]}]}'
    );
    const protoResult = validatePolicyDocument(protoPayload);
    expect(protoResult.valid).toBe(false);
    expect(protoResult.errors.some((e) => e.includes("Prototype pollution"))).toBe(true);

    // Prototype property in condition field path
    const protoField = validatePolicyDocument({
      version: "1.0",
      defaultEffect: "DENY",
      rules: [
        {
          id: "r1",
          name: "Proto path",
          effect: "ALLOW",
          tools: ["*"],
          conditions: [{ field: "params.constructor.prototype", operator: "exists", value: true }],
        },
      ],
    });
    expect(protoField.valid).toBe(false);
  });

  it("Cases 14 & 15: Equal inputs produce equal deterministic outputs regardless of rule ordering", () => {
    const ruleAllow: PolicyDocument["rules"][number] = {
      id: "r-allow",
      name: "Allow",
      effect: "ALLOW",
      priority: 500,
      enabled: true,
      tools: ["payments.transfer"],
      conditions: [{ field: "params.currency", operator: "in", value: ["USD", "EUR"] }],
      explanation: "Allowed currency",
    };
    const ruleApprove: PolicyDocument["rules"][number] = {
      id: "r-approve",
      name: "Approve",
      effect: "REQUIRE_APPROVAL",
      priority: 200,
      enabled: true,
      tools: ["payments.transfer"],
      conditions: [{ field: "params.amount", operator: "greater_than_or_equal", value: 1000 }],
      explanation: "Approval threshold",
    };
    const ruleDeny: PolicyDocument["rules"][number] = {
      id: "r-deny",
      name: "Deny",
      effect: "DENY",
      priority: 10,
      enabled: true,
      tools: ["payments.transfer"],
      conditions: [{ field: "params.blocked", operator: "equals", value: true }],
      explanation: "Explicitly blocked",
    };

    const input = {
      organizationId: "org-1",
      agentId: "agt-1",
      agentRoles: ["finance", "ops"],
      toolSlug: "payments.transfer",
      action: "transfer",
      resource: "ledger:main",
      parameters: { amount: 2500, currency: "USD", blocked: true },
    };

    const pOrderA = makeActivePolicy("pol-det", [ruleAllow, ruleApprove, ruleDeny]);
    const pOrderB = makeActivePolicy("pol-det", [ruleDeny, ruleAllow, ruleApprove]);

    const res1 = evaluatePolicies([pOrderA], input, { evaluatedAtIso: "2026-12-14T00:00:00.000Z" });
    const res2 = evaluatePolicies([pOrderB], input, { evaluatedAtIso: "2026-12-14T00:00:00.000Z" });

    expect(res1).toEqual(res2);
    expect(res1.decision).toBe("DENY");
    expect(res1.contextHash).toBe(res2.contextHash);
  });
});
