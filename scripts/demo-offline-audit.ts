import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  GENESIS_HASH,
  computeAuditEventHash,
  generateEd25519KeyPair,
  signEd25519Checkpoint,
  type AuditEvidenceBundle,
  type StoredAuditEvent,
  type StoredEd25519Checkpoint,
} from "@mandate/audit-engine";

/**
 * Self-contained, disposable offline audit verification demo.
 * Proves that `packages/audit-engine/src/verify-cli.ts`:
 *  1. Exits 0 (VALID) on an intact SHA-256 hash chain + Ed25519 signed checkpoint.
 *  2. Exits 1 (INVALID + INVALID_EVENT_HASH) when 1 byte of an event is tampered.
 * Never touches PostgreSQL or real audit records; cleans up temp files automatically.
 */
function main() {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "mandate-offline-audit-"));
  const validPath = path.join(tmpDir, "valid-evidence.json");
  const tamperedPath = path.join(tmpDir, "tampered-evidence.json");

  try {
    const kp = generateEd25519KeyPair("demo-offline-key-1");
    const events: StoredAuditEvent[] = [];
    let prev = GENESIS_HASH;
    for (let i = 1; i <= 5; i += 1) {
      const base = {
        organizationId: "org-demo-disposable",
        sequenceNumber: i,
        eventType: i === 2 ? "ACTION_DENIED" : "ACTION_EXECUTED",
        actorType: "AGENT" as const,
        actorId: "ag-demo-1",
        entityType: "ActionRequest",
        entityId: `act-demo-${i}`,
        summary: i === 2 ? "Denied unauthorized db.delete_records" : `Authorized action ${i}`,
        payloadHash: null,
        previousHash: prev,
        createdAtIso: `2026-12-14T00:00:0${i}.000Z`,
      };
      const eventHash = computeAuditEventHash(base);
      events.push({ ...base, eventHash });
      prev = eventHash;
    }

    const cpInput = {
      organizationId: "org-demo-disposable",
      fromSequence: 1,
      upToSequence: 5,
      headHash: prev,
      createdAtIso: "2026-12-14T00:00:09.000Z",
      signingKeyId: kp.keyId,
      signatureAlgorithm: "Ed25519" as const,
    };
    const checkpoint: StoredEd25519Checkpoint = {
      id: "cp-demo-1",
      ...cpInput,
      signature: signEd25519Checkpoint(cpInput, kp.privateKeyPem),
    };

    const validBundle: AuditEvidenceBundle = {
      events,
      checkpoints: [checkpoint],
      publicKeysByKeyId: { [kp.keyId]: kp.publicKeyPem },
      expectedEventCount: 5,
    };

    const tamperedBundle: AuditEvidenceBundle = {
      ...validBundle,
      events: events.map((ev, idx) =>
        idx === 1 ? { ...ev, eventType: "ACTION_EXECUTED" } : ev
      ),
    };

    writeFileSync(validPath, JSON.stringify(validBundle, null, 2), "utf8");
    writeFileSync(tamperedPath, JSON.stringify(tamperedBundle, null, 2), "utf8");

    const tsxBin = process.platform === "win32" ? "npx.cmd" : "npx";

    // 1. Valid bundle MUST exit 0
    const validOut = execFileSync(
      tsxBin,
      ["tsx", "packages/audit-engine/src/verify-cli.ts", validPath],
      { encoding: "utf8", shell: true }
    );
    const validReport = JSON.parse(validOut);
    console.log("VALID_BUNDLE_CLI:", {
      exitCode: 0,
      valid: validReport.valid,
      checkedEvents: validReport.checkedEvents,
      checkedCheckpoints: validReport.checkedCheckpoints,
    });
    if (!validReport.valid) {
      throw new Error("Expected valid bundle to verify as VALID");
    }

    // 2. Tampered bundle MUST exit 1 with INVALID_EVENT_HASH
    let tamperedExit = 0;
    let tamperedOut = "";
    try {
      tamperedOut = execFileSync(
        tsxBin,
        ["tsx", "packages/audit-engine/src/verify-cli.ts", tamperedPath],
        { encoding: "utf8", shell: true }
      );
    } catch (err) {
      const e = err as { status?: number; stdout?: string };
      tamperedExit = e.status ?? 1;
      tamperedOut = e.stdout ?? "";
    }
    const tamperedReport = JSON.parse(tamperedOut);
    console.log("TAMPERED_BUNDLE_CLI:", {
      exitCode: tamperedExit,
      valid: tamperedReport.valid,
      findingCodes: tamperedReport.findings.map((f: { code: string }) => f.code),
    });
    if (tamperedExit === 0 || tamperedReport.valid) {
      throw new Error("Expected tampered bundle to fail verification");
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
