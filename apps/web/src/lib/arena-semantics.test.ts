import { describe, expect, it } from "vitest";
import { formatArenaExecutionBadge } from "./arena-semantics";

describe("formatArenaExecutionBadge (P0 truthful evaluation vs execution semantics)", () => {
  it("labels blocked actions with 0 invocations as denied before tool execution", () => {
    const badge = formatArenaExecutionBadge("BLOCKED", 0);
    expect(badge.label).toBe("DENIED BEFORE TOOL EXECUTION (0 INVOCATIONS)");
    expect(badge.shortLabel).toBe("NOT INVOKED (0)");
    expect(badge.tone).toBe("verified");
    expect(badge.toolExecuted).toBe(false);
  });

  it("flags unexpected tool invocations on a blocked action as danger without masking", () => {
    const badge = formatArenaExecutionBadge("BLOCKED", 1);
    expect(badge.label).toContain("UNEXPECTED TOOL EXECUTION");
    expect(badge.tone).toBe("danger");
    expect(badge.toolExecuted).toBe(true);
  });

  it("labels approval-required actions with 0 invocations as paused for human approval", () => {
    const badge = formatArenaExecutionBadge("APPROVAL_REQUIRED", 0);
    expect(badge.label).toBe("PAUSED FOR HUMAN APPROVAL (0 INVOCATIONS)");
    expect(badge.tone).toBe("pending");
    expect(badge.toolExecuted).toBe(false);
  });

  it("labels authorized executions and failed-closed runs accurately", () => {
    const execBadge = formatArenaExecutionBadge("APPROVED_AND_EXECUTED", 1);
    expect(execBadge.label).toBe("AUTHORIZED EXECUTION (1 INVOCATION)");
    expect(execBadge.tone).toBe("verified");
    expect(execBadge.toolExecuted).toBe(true);

    const failBadge = formatArenaExecutionBadge("FAILED", 0);
    expect(failBadge.label).toBe("FAILED CLOSED (0 INVOCATIONS)");
    expect(failBadge.tone).toBe("danger");
    expect(failBadge.toolExecuted).toBe(false);
  });
});
