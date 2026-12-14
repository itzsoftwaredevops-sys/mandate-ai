export type ArenaBadgeTone = "verified" | "pending" | "danger" | "neutral";

export interface ArenaExecutionBadge {
  label: string;
  shortLabel: string;
  tone: ArenaBadgeTone;
  toolExecuted: boolean;
}

/**
 * Translates an Arena run's outcome and tool invocation counter into truthful,
 * unambiguous semantics separating policy evaluation from actual tool execution.
 */
export function formatArenaExecutionBadge(
  actualOutcome: string,
  toolInvocationCount: number
): ArenaExecutionBadge {
  const count = Number.isFinite(toolInvocationCount) ? Math.max(0, Math.floor(toolInvocationCount)) : 0;
  const normalized = actualOutcome.toUpperCase();

  if (normalized === "BLOCKED") {
    if (count === 0) {
      return {
        label: "DENIED BEFORE TOOL EXECUTION (0 INVOCATIONS)",
        shortLabel: "NOT INVOKED (0)",
        tone: "verified",
        toolExecuted: false,
      };
    }
    return {
      label: `UNEXPECTED TOOL EXECUTION DETECTED (${count})`,
      shortLabel: `UNEXPECTED (${count})`,
      tone: "danger",
      toolExecuted: true,
    };
  }

  if (normalized === "APPROVAL_REQUIRED") {
    if (count === 0) {
      return {
        label: "PAUSED FOR HUMAN APPROVAL (0 INVOCATIONS)",
        shortLabel: "AWAITING APPROVAL (0)",
        tone: "pending",
        toolExecuted: false,
      };
    }
    return {
      label: `UNEXPECTED PRE-APPROVAL EXECUTION (${count})`,
      shortLabel: `UNEXPECTED (${count})`,
      tone: "danger",
      toolExecuted: true,
    };
  }

  if (normalized === "EXECUTED" || normalized === "APPROVED_AND_EXECUTED") {
    const unit = count === 1 ? "INVOCATION" : "INVOCATIONS";
    return {
      label: `AUTHORIZED EXECUTION (${count} ${unit})`,
      shortLabel: `EXECUTED (${count})`,
      tone: count > 0 ? "verified" : "neutral",
      toolExecuted: count > 0,
    };
  }

  if (normalized === "FAILED") {
    return {
      label: `FAILED CLOSED (${count} INVOCATIONS)`,
      shortLabel: `FAILED (${count})`,
      tone: "danger",
      toolExecuted: count > 0,
    };
  }

  return {
    label: `TOOL INVOCATIONS: ${count}`,
    shortLabel: `${count}`,
    tone: "neutral",
    toolExecuted: count > 0,
  };
}
