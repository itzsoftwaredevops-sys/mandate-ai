# MANDATE AI — Production Cryptographic Signing Architecture (`F-13`)

**Local Dev / RC Implementation:** Implemented and tested (`FileSystemEd25519KeyProvider` in `.mandate-keys/`, `InMemoryEd25519KeyProvider` for tests).  
**External KMS/HSM Provider:** Designed interface (`AuditKeyProvider`); external cloud KMS/HSM adapter deferred to production infrastructure deployment (no paid infrastructure enabled in RC).

---

## 1. Current Verified Guarantees

- **Strict Private-Key Isolation:** Ed25519 private keys are never stored in PostgreSQL (`audit_signing_keys` stores public keys only), never tracked in Git (`.mandate-keys/`, `*.pem`, `*.key` gitignored), never bundled into `.next/static/`, and never shipped in `@mandate/agent-sdk/dist/`.
- **Key ID Validation & Anti-Overwrite:** `AuditService.rotateSigningKey()` enforces `/^[a-zA-Z0-9_-]{3,64}$/` (blocking path traversal) and rejects duplicate `keyId` rows (`409 KEY_ID_ALREADY_EXISTS`).
- **Historical Verification Across Rotation:** `verifyAuditEvidenceBundle()` resolves each checkpoint's `signingKeyId` against `publicKeysByKeyId`, preserving verification of historical checkpoints after key rotation.
- **Fail-Closed Behavior:** Missing private keys or signing failures abort checkpoint creation without persisting unverified checkpoints.

---

## 2. Provider-Neutral Production Interface (`AuditKeyProvider`)

`packages/core/src/audit-service.ts` abstracts signing behind `AuditKeyProvider`:
- `getActiveKey(): Promise<{ keyId: string; publicKeyPem: string; privateKeyPem: string }>` (or KMS-backed remote `sign(canonicalPayload)` extension for HSM non-exportable keys).
- **Production Upgrade Path (Deferred):**
  1. Replace `FileSystemEd25519KeyProvider` with a KMS/HSM signer (e.g., AWS KMS, GCP Cloud KMS, or HashiCorp Vault Transit Ed25519) so private key material never enters application memory.
  2. Anchor signed checkpoint heads externally to append-only WORM storage (e.g., S3 Object Lock / GCS Bucket Lock / transparency log) to protect against privileged DBA table deletion.
