import { readFileSync } from "node:fs";
import { verifyAuditEvidenceBundle, type AuditEvidenceBundle } from "./ed25519";

function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error("Usage: tsx packages/audit-engine/src/verify-cli.ts <exported-evidence.json>");
    process.exit(2);
  }

  let parsed: AuditEvidenceBundle;
  try {
    const raw = readFileSync(filePath, "utf8");
    parsed = JSON.parse(raw) as AuditEvidenceBundle;
  } catch (err) {
    console.error("Failed to read or parse evidence JSON:", (err as Error).message);
    process.exit(2);
  }

  const report = verifyAuditEvidenceBundle(parsed);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.valid ? 0 : 1);
}

main();
