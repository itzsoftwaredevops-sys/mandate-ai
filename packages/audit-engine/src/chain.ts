import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalizeJson, sha256Hex } from "@mandate/shared-types";

export const GENESIS_HASH = "0".repeat(64);

export interface AuditEventHashInput {
  organizationId: string;
  sequenceNumber: number;
  eventType: string;
  actorType: string;
  actorId: string;
  resourceType: string;
  resourceId: string;
  payload: Record<string, unknown>;
  createdAtIso: string;
  previousHash: string;
}

export interface StoredAuditEvent extends AuditEventHashInput {
  id: string;
  eventHash: string;
}

export interface AuditCheckpointInput {
  organizationId: string;
  upToSequence: number;
  headHash: string;
  createdAtIso: string;
}

export interface StoredAuditCheckpoint extends AuditCheckpointInput {
  id: string;
  signature: string;
}

export function computeAuditEventHash(input: AuditEventHashInput): string {
  const canonical = canonicalizeJson({
    organizationId: input.organizationId,
    sequenceNumber: input.sequenceNumber,
    eventType: input.eventType,
    actorType: input.actorType,
    actorId: input.actorId,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    payload: input.payload,
    createdAtIso: input.createdAtIso,
    previousHash: input.previousHash,
  });
  return sha256Hex(canonical);
}

export function signAuditCheckpoint(input: AuditCheckpointInput, secret: string): string {
  if (!secret || secret.length < 16) {
    throw new Error("Audit checkpoint HMAC secret must be at least 16 characters");
  }
  const canonical = canonicalizeJson(input);
  return createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
}

export function verifyAuditCheckpointSignature(
  checkpoint: StoredAuditCheckpoint,
  secret: string
): boolean {
  const expected = signAuditCheckpoint(
    {
      organizationId: checkpoint.organizationId,
      upToSequence: checkpoint.upToSequence,
      headHash: checkpoint.headHash,
      createdAtIso: checkpoint.createdAtIso,
    },
    secret
  );
  const a = Buffer.from(checkpoint.signature, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface AuditVerificationResult {
  valid: boolean;
  checkedEvents: number;
  checkedCheckpoints: number;
  errors: string[];
}

export function verifyAuditChain(
  events: StoredAuditEvent[],
  checkpoints: StoredAuditCheckpoint[] = [],
  checkpointSecret?: string
): AuditVerificationResult {
  const errors: string[] = [];
  const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const hashBySeq = new Map<number, string>();

  let expectedPreviousHash = GENESIS_HASH;
  let expectedSequence = 1;

  for (const event of sorted) {
    if (event.sequenceNumber !== expectedSequence) {
      errors.push(
        `Sequence gap or out-of-order event: expected ${expectedSequence}, got ${event.sequenceNumber}`
      );
    }
    if (event.previousHash !== expectedPreviousHash) {
      errors.push(
        `Hash chain break at sequence ${event.sequenceNumber}: previousHash mismatch`
      );
    }
    const recomputed = computeAuditEventHash({
      organizationId: event.organizationId,
      sequenceNumber: event.sequenceNumber,
      eventType: event.eventType,
      actorType: event.actorType,
      actorId: event.actorId,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      payload: event.payload,
      createdAtIso: event.createdAtIso,
      previousHash: event.previousHash,
    });
    if (recomputed !== event.eventHash) {
      errors.push(`Tampered audit event detected at sequence ${event.sequenceNumber}`);
    }
    hashBySeq.set(event.sequenceNumber, event.eventHash);
    expectedPreviousHash = event.eventHash;
    expectedSequence = event.sequenceNumber + 1;
  }

  let checkedCheckpoints = 0;
  for (const cp of checkpoints) {
    checkedCheckpoints += 1;
    const eventHashAtSeq = hashBySeq.get(cp.upToSequence);
    if (!eventHashAtSeq) {
      errors.push(`Checkpoint ${cp.id} references missing sequence ${cp.upToSequence}`);
    } else if (eventHashAtSeq !== cp.headHash) {
      errors.push(`Checkpoint ${cp.id} headHash mismatch at sequence ${cp.upToSequence}`);
    }
    if (checkpointSecret) {
      if (!verifyAuditCheckpointSignature(cp, checkpointSecret)) {
        errors.push(`Checkpoint ${cp.id} HMAC signature verification failed`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    checkedEvents: sorted.length,
    checkedCheckpoints,
    errors,
  };
}
