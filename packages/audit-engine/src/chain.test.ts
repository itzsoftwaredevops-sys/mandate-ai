import { describe, expect, it } from "vitest";
import {
  computeAuditEventHash,
  GENESIS_HASH,
  signAuditCheckpoint,
  verifyAuditChain,
  type StoredAuditCheckpoint,
  type StoredAuditEvent,
} from "./chain";

describe("audit hash chain and checkpoints", () => {
  const secret = "test-checkpoint-hmac-secret-32-chars";

  it("verifies a valid chain and signed checkpoint, and detects tampering", () => {
    const base1 = {
      organizationId: "org-1",
      sequenceNumber: 1,
      eventType: "ACTION_DENIED",
      actorType: "AGENT",
      actorId: "agent-1",
      resourceType: "ACTION_REQUEST",
      resourceId: "act-1",
      payload: { tool: "db.delete_records" },
      createdAtIso: "2026-12-14T00:00:00.000Z",
      previousHash: GENESIS_HASH,
    };
    const ev1: StoredAuditEvent = {
      id: "ev-1",
      ...base1,
      eventHash: computeAuditEventHash(base1),
    };

    const base2 = {
      organizationId: "org-1",
      sequenceNumber: 2,
      eventType: "APPROVAL_REQUESTED",
      actorType: "AGENT",
      actorId: "agent-1",
      resourceType: "APPROVAL_REQUEST",
      resourceId: "apr-1",
      payload: { amount: 25000 },
      createdAtIso: "2026-12-14T00:01:00.000Z",
      previousHash: ev1.eventHash,
    };
    const ev2: StoredAuditEvent = {
      id: "ev-2",
      ...base2,
      eventHash: computeAuditEventHash(base2),
    };

    const cpInput = {
      organizationId: "org-1",
      upToSequence: 2,
      headHash: ev2.eventHash,
      createdAtIso: "2026-12-14T00:02:00.000Z",
    };
    const cp: StoredAuditCheckpoint = {
      id: "cp-1",
      ...cpInput,
      signature: signAuditCheckpoint(cpInput, secret),
    };

    const ok = verifyAuditChain([ev1, ev2], [cp], secret);
    expect(ok.valid).toBe(true);
    expect(ok.checkedEvents).toBe(2);
    expect(ok.checkedCheckpoints).toBe(1);

    // Tamper with ev1 payload
    const tamperedEv1: StoredAuditEvent = {
      ...ev1,
      payload: { tool: "db.read_only" },
    };
    const failed = verifyAuditChain([tamperedEv1, ev2], [cp], secret);
    expect(failed.valid).toBe(false);
    expect(failed.errors.some((e) => e.includes("Tampered audit event"))).toBe(true);
  });
});
