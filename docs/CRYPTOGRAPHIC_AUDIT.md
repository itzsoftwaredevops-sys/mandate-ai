# MANDATE AI — Cryptographic Audit Evidence & Ed25519 Checkpoints

## 1. Tamper-Evident Hash Chain + Ed25519 Checkpoints

- Every security-relevant event appends a row to `audit_events` with per-organization `sequenceNumber`, `previousHash` (genesis `"0".repeat(64)` at sequence 1), and `eventHash = SHA-256(canonicalJson(eventEnvelope))`.
- Signed checkpoints (`audit_checkpoints`) anchor sequence range `[fromSequence, upToSequence]` and `headHash` using **Ed25519** (`node:crypto`) over canonical JSON metadata including `signingKeyId` and `signatureAlgorithm: "Ed25519"`.

## 2. Signing Key Management & Rotation

- **Private keys are NEVER stored in PostgreSQL, NEVER exposed via API, and NEVER committed to Git** (`.mandate-keys/`, `*.pem`, `*.key` are gitignored).
- **Local Development:** `LocalDevEd25519KeyProvider` loads from `AUDIT_ED25519_PRIVATE_KEY_PEM` / `AUDIT_ED25519_PUBLIC_KEY_PEM` env vars or generates a protected local dev keypair in `.mandate-keys/`.
- **Public Key Registry (`audit_signing_keys`):** Stores ONLY public keys and rotation metadata (`keyId`, `publicKeyPem`, `isActive`, `rotatedAt`). Rotating to a new key marks prior keys inactive without deleting them, so historical checkpoints remain independently verifiable.
- **Production Requirement:** Production deployments must replace `LocalDevEd25519KeyProvider` with a KMS/HSM-backed signer (e.g., Cloud KMS / AWS KMS / Vault Transit) with hardware-protected private keys and external WORM/append-only checkpoint anchoring.

## 3. Honest Security Guarantees & Limitations

- Hash chains and Ed25519 signatures make **retroactive tampering detectable**—they do **not** by themselves prevent a compromised database administrator from deleting or rewriting rows.
- Independent detection requires anchoring checkpoints externally (or exporting bundles) and verifying them against trusted public keys.

## 4. Independent Offline CLI Verification

Export an organization's evidence bundle (contains zero private keys) via `GET /api/v1/audit/export`, then verify completely offline without DB or private key access:

```bash
npm run audit:verify-file -- ./mandate-audit-evidence.json
```

Exit code `0` indicates `VALID`; exit code `1` indicates detected tampering, sequence gaps, incomplete evidence, unknown signing key, or invalid Ed25519 signature.
