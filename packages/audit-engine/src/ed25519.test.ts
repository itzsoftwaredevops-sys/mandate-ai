import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeAuditEventHash, GENESIS_HASH, type StoredAuditEvent } from "./chain";
import {
  generateEd25519KeyPair,
  signEd25519Checkpoint,
  verifyAuditEvidenceBundle,
  type AuditEvidenceBundle,
  type StoredEd25519Checkpoint,
} from "./ed25519";

function buildChain(count: number, orgId = "org-1"): StoredAuditEvent[] {
  const events: StoredAuditEvent[] = [];
  let prev = GENESIS_HASH;
  for (let seq = 1; seq <= count; seq += 1) {
    const base = {
      organizationId: orgId,
      sequenceNumber: seq,
      eventType: seq === 1 ? "APPROVAL_REQUESTED" : "APPROVAL_APPROVED",
      actorType: "USER",
      actorId: "usr-1",
      resourceType: "APPROVAL_REQUEST",
      resourceId: `apr-${seq}`,
      payload: { seq, amount: 1000 * seq },
      createdAtIso: `2026-12-14T00:0${seq}:00.000Z`,
      previousHash: prev,
    };
    const eventHash = computeAuditEventHash(base);
    events.push({ id: `ev-${seq}`, ...base, eventHash });
    prev = eventHash;
  }
  return events;
}

describe("Ed25519 checkpoints, key rotation, tamper detection, and independent CLI verification", () => {
  it("verifies valid chain + checkpoints across key rotation and detects all tampering/incomplete cases", () => {
    const events = buildChain(3);
    const keyV1 = generateEd25519KeyPair("ed25519-k1");
    const keyV2 = generateEd25519KeyPair("ed25519-k2");

    const cp1Input = {
      organizationId: "org-1",
      fromSequence: 1,
      upToSequence: 2,
      headHash: events[1]!.eventHash,
      createdAtIso: "2026-12-14T00:10:00.000Z",
      signingKeyId: keyV1.keyId,
      signatureAlgorithm: "Ed25519" as const,
    };
    const cp1: StoredEd25519Checkpoint = {
      id: "cp-1",
      ...cp1Input,
      signature: signEd25519Checkpoint(cp1Input, keyV1.privateKeyPem),
    };

    const cp2Input = {
      organizationId: "org-1",
      fromSequence: 1,
      upToSequence: 3,
      headHash: events[2]!.eventHash,
      createdAtIso: "2026-12-14T00:20:00.000Z",
      signingKeyId: keyV2.keyId,
      signatureAlgorithm: "Ed25519" as const,
    };
    const cp2: StoredEd25519Checkpoint = {
      id: "cp-2",
      ...cp2Input,
      signature: signEd25519Checkpoint(cp2Input, keyV2.privateKeyPem),
    };

    const validBundle: AuditEvidenceBundle = {
      events,
      checkpoints: [cp1, cp2],
      publicKeysByKeyId: {
        [keyV1.keyId]: keyV1.publicKeyPem,
        [keyV2.keyId]: keyV2.publicKeyPem,
      },
      expectedEventCount: 3,
    };

    // Valid chain + historical checkpoint after key rotation
    const ok = verifyAuditEvidenceBundle(validBundle);
    expect(ok.valid).toBe(true);
    expect(ok.checkedEvents).toBe(3);
    expect(ok.checkedCheckpoints).toBe(2);

    // Modified event data
    const tamperedData = verifyAuditEvidenceBundle({
      ...validBundle,
      events: [{ ...events[0]!, payload: { seq: 1, amount: 999999 } }, events[1]!, events[2]!],
    });
    expect(tamperedData.valid).toBe(false);
    expect(tamperedData.findings.some((f) => f.code === "INVALID_EVENT_HASH")).toBe(true);

    // Modified event hash
    const tamperedHash = verifyAuditEvidenceBundle({
      ...validBundle,
      events: [{ ...events[0]!, eventHash: "f".repeat(64) }, events[1]!, events[2]!],
    });
    expect(tamperedHash.valid).toBe(false);
    expect(tamperedHash.findings.some((f) => f.code === "INVALID_EVENT_HASH")).toBe(true);

    // Broken previous-hash linkage
    const brokenLink = verifyAuditEvidenceBundle({
      ...validBundle,
      events: [events[0]!, { ...events[1]!, previousHash: "a".repeat(64) }, events[2]!],
    });
    expect(brokenLink.valid).toBe(false);
    expect(brokenLink.findings.some((f) => f.code === "BROKEN_PREVIOUS_HASH")).toBe(true);

    // Modified checkpoint
    const modifiedCp = verifyAuditEvidenceBundle({
      ...validBundle,
      checkpoints: [{ ...cp1, upToSequence: 3 }],
    });
    expect(modifiedCp.valid).toBe(false);
    expect(modifiedCp.findings.some((f) => f.code === "INVALID_CHECKPOINT_SIGNATURE")).toBe(true);

    // Invalid signature
    const badSig = verifyAuditEvidenceBundle({
      ...validBundle,
      checkpoints: [{ ...cp1, signature: "00".repeat(64) }],
    });
    expect(badSig.valid).toBe(false);
    expect(badSig.findings.some((f) => f.code === "INVALID_CHECKPOINT_SIGNATURE")).toBe(true);

    // Unknown signing key
    const unknownKey = verifyAuditEvidenceBundle({
      ...validBundle,
      publicKeysByKeyId: { [keyV2.keyId]: keyV2.publicKeyPem }, // missing k1
    });
    expect(unknownKey.valid).toBe(false);
    expect(unknownKey.findings.some((f) => f.code === "UNKNOWN_SIGNING_KEY")).toBe(true);

    // Incomplete evidence is never reported as valid
    const incomplete = verifyAuditEvidenceBundle({
      ...validBundle,
      events: [events[0]!],
      expectedEventCount: 3,
    });
    expect(incomplete.valid).toBe(false);
    expect(incomplete.findings.some((f) => f.code === "INCOMPLETE_EVIDENCE")).toBe(true);

    // Independent CLI verification of exported JSON without DB or private keys
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "mandate-audit-cli-"));
    try {
      const validFile = path.join(tmpDir, "valid.json");
      const tamperedFile = path.join(tmpDir, "tampered.json");
      writeFileSync(validFile, JSON.stringify(validBundle), "utf8");
      writeFileSync(
        tamperedFile,
        JSON.stringify({
          ...validBundle,
          events: [{ ...events[0]!, payload: { seq: 1, amount: 0 } }, events[1]!, events[2]!],
        }),
        "utf8"
      );

      const cliPath = path.resolve(process.cwd(), "packages/audit-engine/src/verify-cli.ts");
      const out = execFileSync(process.execPath, ["--import", "tsx", cliPath, validFile], {
        encoding: "utf8",
      });
      const parsedOut = JSON.parse(out) as { valid: boolean };
      expect(parsedOut.valid).toBe(true);

      let failedExit = false;
      try {
        execFileSync(process.execPath, ["--import", "tsx", cliPath, tamperedFile], {
          encoding: "utf8",
        });
      } catch (err) {
        failedExit = (err as { status?: number }).status === 1;
      }
      expect(failedExit).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
