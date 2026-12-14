import { generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { canonicalizeJson } from "@mandate/shared-types";
import { computeAuditEventHash, GENESIS_HASH, type StoredAuditEvent } from "./chain";

export interface Ed25519KeyPair {
  keyId: string;
  algorithm: "Ed25519";
  publicKeyPem: string;
  privateKeyPem: string;
}

export interface Ed25519CheckpointInput {
  organizationId: string;
  fromSequence: number;
  upToSequence: number;
  headHash: string;
  createdAtIso: string;
  signingKeyId: string;
  signatureAlgorithm: "Ed25519";
}

export interface StoredEd25519Checkpoint extends Ed25519CheckpointInput {
  id: string;
  signature: string;
}

export type VerificationFindingCode =
  | "INCOMPLETE_EVIDENCE"
  | "SEQUENCE_GAP"
  | "BROKEN_PREVIOUS_HASH"
  | "INVALID_EVENT_HASH"
  | "INVALID_CHECKPOINT_RANGE"
  | "CHECKPOINT_HEAD_HASH_MISMATCH"
  | "UNKNOWN_SIGNING_KEY"
  | "INVALID_CHECKPOINT_SIGNATURE";

export interface VerificationFinding {
  code: VerificationFindingCode;
  message: string;
  sequenceNumber?: number;
  checkpointId?: string;
}

export interface AuditEvidenceBundle {
  events: StoredAuditEvent[];
  checkpoints: StoredEd25519Checkpoint[];
  publicKeysByKeyId: Record<string, string>;
  expectedEventCount?: number;
}

export interface AuditEvidenceVerificationReport {
  valid: boolean;
  status: "VALID" | "INVALID";
  checkedEvents: number;
  checkedCheckpoints: number;
  findings: VerificationFinding[];
  errors: string[];
}

export function generateEd25519KeyPair(keyId: string): Ed25519KeyPair {
  if (!keyId || keyId.trim().length < 2) {
    throw new Error("keyId must be at least 2 characters");
  }
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return {
    keyId: keyId.trim(),
    algorithm: "Ed25519",
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
  };
}

export function canonicalizeEd25519Checkpoint(input: Ed25519CheckpointInput): string {
  return canonicalizeJson({
    organizationId: input.organizationId,
    fromSequence: input.fromSequence,
    upToSequence: input.upToSequence,
    headHash: input.headHash,
    createdAtIso: input.createdAtIso,
    signingKeyId: input.signingKeyId,
    signatureAlgorithm: input.signatureAlgorithm,
  });
}

export function signEd25519Checkpoint(
  input: Ed25519CheckpointInput,
  privateKeyPem: string
): string {
  const canonical = canonicalizeEd25519Checkpoint(input);
  const sig = cryptoSign(null, Buffer.from(canonical, "utf8"), privateKeyPem);
  return sig.toString("hex");
}

export function verifyEd25519CheckpointSignature(
  checkpoint: StoredEd25519Checkpoint,
  publicKeyPem: string
): boolean {
  try {
    const canonical = canonicalizeEd25519Checkpoint({
      organizationId: checkpoint.organizationId,
      fromSequence: checkpoint.fromSequence,
      upToSequence: checkpoint.upToSequence,
      headHash: checkpoint.headHash,
      createdAtIso: checkpoint.createdAtIso,
      signingKeyId: checkpoint.signingKeyId,
      signatureAlgorithm: checkpoint.signatureAlgorithm,
    });
    const sigBuf = Buffer.from(checkpoint.signature, "hex");
    if (sigBuf.length === 0) return false;
    return cryptoVerify(null, Buffer.from(canonical, "utf8"), publicKeyPem, sigBuf);
  } catch {
    return false;
  }
}

/**
 * Independently verifies an audit event chain and Ed25519-signed checkpoints using ONLY
 * exported audit evidence and public keys (never requires private keys or DB access).
 * Fails closed on incomplete evidence, sequence gaps, hash mismatches, unknown keys, or bad signatures.
 */
export function verifyAuditEvidenceBundle(
  bundle: AuditEvidenceBundle
): AuditEvidenceVerificationReport {
  const findings: VerificationFinding[] = [];
  const sortedEvents = [...bundle.events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const hashBySeq = new Map<number, string>();

  if (
    bundle.expectedEventCount !== undefined &&
    sortedEvents.length < bundle.expectedEventCount
  ) {
    findings.push({
      code: "INCOMPLETE_EVIDENCE",
      message: `Incomplete audit evidence: expected ${bundle.expectedEventCount} events, received ${sortedEvents.length}`,
    });
  }

  if (sortedEvents.length === 0 && bundle.checkpoints.length > 0) {
    findings.push({
      code: "INCOMPLETE_EVIDENCE",
      message: "Checkpoints were provided without any corresponding audit events",
    });
  }

  let expectedPreviousHash = GENESIS_HASH;
  let expectedSequence = 1;

  for (const event of sortedEvents) {
    if (event.sequenceNumber !== expectedSequence) {
      findings.push({
        code: "SEQUENCE_GAP",
        sequenceNumber: event.sequenceNumber,
        message: `Sequence gap or duplicate at event ${event.id}: expected sequence ${expectedSequence}, got ${event.sequenceNumber}`,
      });
    }

    if (event.previousHash !== expectedPreviousHash) {
      findings.push({
        code: "BROKEN_PREVIOUS_HASH",
        sequenceNumber: event.sequenceNumber,
        message: `Broken previousHash linkage at sequence ${event.sequenceNumber}`,
      });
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
      findings.push({
        code: "INVALID_EVENT_HASH",
        sequenceNumber: event.sequenceNumber,
        message: `Invalid eventHash (modified data or hash) at sequence ${event.sequenceNumber}`,
      });
    }

    hashBySeq.set(event.sequenceNumber, event.eventHash);
    expectedPreviousHash = event.eventHash;
    expectedSequence = event.sequenceNumber + 1;
  }

  let checkedCheckpoints = 0;
  for (const cp of bundle.checkpoints) {
    checkedCheckpoints += 1;

    if (cp.fromSequence < 1 || cp.upToSequence < cp.fromSequence) {
      findings.push({
        code: "INVALID_CHECKPOINT_RANGE",
        checkpointId: cp.id,
        message: `Checkpoint ${cp.id} has invalid sequence range [${cp.fromSequence}, ${cp.upToSequence}]`,
      });
      continue;
    }

    if (!hashBySeq.has(cp.fromSequence) || !hashBySeq.has(cp.upToSequence)) {
      findings.push({
        code: "INCOMPLETE_EVIDENCE",
        checkpointId: cp.id,
        message: `Checkpoint ${cp.id} range [${cp.fromSequence}, ${cp.upToSequence}] is not fully covered by supplied events`,
      });
    } else if (hashBySeq.get(cp.upToSequence) !== cp.headHash) {
      findings.push({
        code: "CHECKPOINT_HEAD_HASH_MISMATCH",
        checkpointId: cp.id,
        message: `Checkpoint ${cp.id} headHash does not match event hash at sequence ${cp.upToSequence}`,
      });
    }

    const publicKeyPem = bundle.publicKeysByKeyId[cp.signingKeyId];
    if (!publicKeyPem) {
      findings.push({
        code: "UNKNOWN_SIGNING_KEY",
        checkpointId: cp.id,
        message: `Unknown signing key '${cp.signingKeyId}' for checkpoint ${cp.id}`,
      });
      continue;
    }

    if (!verifyEd25519CheckpointSignature(cp, publicKeyPem)) {
      findings.push({
        code: "INVALID_CHECKPOINT_SIGNATURE",
        checkpointId: cp.id,
        message: `Ed25519 signature verification failed for checkpoint ${cp.id}`,
      });
    }
  }

  const valid = findings.length === 0;
  return {
    valid,
    status: valid ? "VALID" : "INVALID",
    checkedEvents: sortedEvents.length,
    checkedCheckpoints,
    findings,
    errors: findings.map((f) => f.message),
  };
}
