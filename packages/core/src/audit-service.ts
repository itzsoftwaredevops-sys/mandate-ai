import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import {
  generateEd25519KeyPair,
  signEd25519Checkpoint,
  verifyAuditEvidenceBundle,
  type AuditEvidenceBundle,
  type AuditEvidenceVerificationReport,
  type Ed25519KeyPair,
  type StoredAuditEvent,
  type StoredEd25519Checkpoint,
} from "@mandate/audit-engine";
import { ConflictError, NotFoundError } from "./errors";
import type { AuthenticatedHuman } from "./identity-service";
import { assertPermission } from "./rbac";

export interface SigningKeyProvider {
  getActiveKeyPair(): Ed25519KeyPair;
  rotateKey(newKeyId: string): Ed25519KeyPair;
}

/**
 * Local-development Ed25519 signing key provider.
 * Loads from env (AUDIT_ED25519_PRIVATE_KEY_PEM / AUDIT_ED25519_PUBLIC_KEY_PEM)
 * or persists a gitignored local dev keypair in `.mandate-keys/`.
 * Private keys are NEVER stored in PostgreSQL or exposed to clients.
 * Production deployments must replace this with a KMS/HSM signer.
 */
export class LocalDevEd25519KeyProvider implements SigningKeyProvider {
  private activeKey: Ed25519KeyPair | null = null;
  private readonly keyDir: string;

  constructor(keyDir?: string) {
    this.keyDir = keyDir ?? path.resolve(process.cwd(), ".mandate-keys");
  }

  getActiveKeyPair(): Ed25519KeyPair {
    if (this.activeKey) return this.activeKey;

    const envPriv = process.env.AUDIT_ED25519_PRIVATE_KEY_PEM?.replace(/\\n/g, "\n").trim();
    const envPub = process.env.AUDIT_ED25519_PUBLIC_KEY_PEM?.replace(/\\n/g, "\n").trim();
    const envKeyId = process.env.AUDIT_ED25519_KEY_ID?.trim() || "ed25519-local-v1";

    if (envPriv && envPub) {
      this.activeKey = {
        keyId: envKeyId,
        algorithm: "Ed25519",
        privateKeyPem: envPriv,
        publicKeyPem: envPub,
      };
      return this.activeKey;
    }

    const metaPath = path.join(this.keyDir, "active-key.json");
    if (existsSync(metaPath)) {
      const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as {
        keyId: string;
        publicKeyPath: string;
        privateKeyPath: string;
      };
      if (existsSync(parsed.publicKeyPath) && existsSync(parsed.privateKeyPath)) {
        this.activeKey = {
          keyId: parsed.keyId,
          algorithm: "Ed25519",
          publicKeyPem: readFileSync(parsed.publicKeyPath, "utf8"),
          privateKeyPem: readFileSync(parsed.privateKeyPath, "utf8"),
        };
        return this.activeKey;
      }
    }

    return this.rotateKey(envKeyId);
  }

  rotateKey(newKeyId: string): Ed25519KeyPair {
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(newKeyId)) {
      throw new ConflictError(
        "Signing key ID must be 3-64 alphanumeric, hyphen, or underscore characters",
        "INVALID_KEY_ID"
      );
    }
    const pair = generateEd25519KeyPair(newKeyId);
    mkdirSync(this.keyDir, { recursive: true });
    const pubPath = path.join(this.keyDir, `${pair.keyId}.pub.pem`);
    const privPath = path.join(this.keyDir, `${pair.keyId}.priv.pem`);
    writeFileSync(pubPath, pair.publicKeyPem, { encoding: "utf8", mode: 0o644 });
    writeFileSync(privPath, pair.privateKeyPem, { encoding: "utf8", mode: 0o600 });
    writeFileSync(
      path.join(this.keyDir, "active-key.json"),
      JSON.stringify(
        { keyId: pair.keyId, publicKeyPath: pubPath, privateKeyPath: privPath },
        null,
        2
      ),
      { encoding: "utf8", mode: 0o600 }
    );
    this.activeKey = pair;
    return pair;
  }
}

export class InMemoryEd25519KeyProvider implements SigningKeyProvider {
  private activeKey: Ed25519KeyPair;

  constructor(initialKeyId = "ed25519-test-v1") {
    this.activeKey = generateEd25519KeyPair(initialKeyId);
  }

  getActiveKeyPair(): Ed25519KeyPair {
    return this.activeKey;
  }

  rotateKey(newKeyId: string): Ed25519KeyPair {
    this.activeKey = generateEd25519KeyPair(newKeyId);
    return this.activeKey;
  }
}

export class AuditService {
  private readonly keyProvider: SigningKeyProvider;

  constructor(
    private readonly db: PrismaClient,
    keyProvider?: SigningKeyProvider
  ) {
    this.keyProvider = keyProvider ?? new LocalDevEd25519KeyProvider();
  }

  private async ensurePublicKeyRegistered(pair: Ed25519KeyPair): Promise<void> {
    await this.db.auditSigningKey.upsert({
      where: { keyId: pair.keyId },
      update: { isActive: true },
      create: {
        keyId: pair.keyId,
        algorithm: pair.algorithm,
        publicKeyPem: pair.publicKeyPem,
        isActive: true,
      },
    });
  }

  async rotateSigningKey(
    actor: AuthenticatedHuman,
    newKeyId: string
  ): Promise<{ keyId: string; algorithm: "Ed25519"; publicKeyPem: string }> {
    assertPermission(actor.role, "org:update");
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(newKeyId)) {
      throw new ConflictError(
        "Signing key ID must be 3-64 alphanumeric, hyphen, or underscore characters",
        "INVALID_KEY_ID"
      );
    }
    const existing = await this.db.auditSigningKey.findUnique({ where: { keyId: newKeyId } });
    if (existing) {
      throw new ConflictError(
        `Signing key ID '${newKeyId}' already exists and cannot be overwritten`,
        "KEY_ID_ALREADY_EXISTS"
      );
    }
    const nextPair = this.keyProvider.rotateKey(newKeyId);

    await this.db.$transaction([
      this.db.auditSigningKey.updateMany({
        where: { isActive: true },
        data: { isActive: false, rotatedAt: new Date() },
      }),
      this.db.auditSigningKey.create({
        data: {
          keyId: nextPair.keyId,
          algorithm: nextPair.algorithm,
          publicKeyPem: nextPair.publicKeyPem,
          isActive: true,
        },
      }),
    ]);

    return {
      keyId: nextPair.keyId,
      algorithm: nextPair.algorithm,
      publicKeyPem: nextPair.publicKeyPem,
    };
  }

  async listEvents(
    actor: AuthenticatedHuman,
    options: { limit?: number; offset?: number; eventType?: string } = {}
  ) {
    assertPermission(actor.role, "audit:read");
    const limit = Math.min(200, Math.max(1, options.limit ?? 50));
    const offset = Math.max(0, options.offset ?? 0);

    const [events, total] = await Promise.all([
      this.db.auditEvent.findMany({
        where: {
          organizationId: actor.organizationId,
          ...(options.eventType ? { eventType: options.eventType } : {}),
        },
        orderBy: { sequenceNumber: "desc" },
        take: limit,
        skip: offset,
      }),
      this.db.auditEvent.count({
        where: {
          organizationId: actor.organizationId,
          ...(options.eventType ? { eventType: options.eventType } : {}),
        },
      }),
    ]);

    return { events, total, limit, offset };
  }

  async listPublicSigningKeys(actor: AuthenticatedHuman) {
    assertPermission(actor.role, "audit:read");
    const activePair = this.keyProvider.getActiveKeyPair();
    await this.ensurePublicKeyRegistered(activePair);
    return this.db.auditSigningKey.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        keyId: true,
        algorithm: true,
        publicKeyPem: true,
        isActive: true,
        rotatedAt: true,
        createdAt: true,
      },
    });
  }

  async createCheckpoint(actor: AuthenticatedHuman) {
    assertPermission(actor.role, "audit:verify");

    const latestEvent = await this.db.auditEvent.findFirst({
      where: { organizationId: actor.organizationId },
      orderBy: { sequenceNumber: "desc" },
    });

    if (!latestEvent) {
      throw new ConflictError("Cannot create an audit checkpoint with zero audit events");
    }

    const activePair = this.keyProvider.getActiveKeyPair();
    await this.ensurePublicKeyRegistered(activePair);

    const createdAt = new Date();
    const createdAtIso = createdAt.toISOString();
    const fromSequence = 1;
    const upToSequence = latestEvent.sequenceNumber;

    const signature = signEd25519Checkpoint(
      {
        organizationId: actor.organizationId,
        fromSequence,
        upToSequence,
        headHash: latestEvent.eventHash,
        createdAtIso,
        signingKeyId: activePair.keyId,
        signatureAlgorithm: "Ed25519",
      },
      activePair.privateKeyPem
    );

    const checkpoint = await this.db.auditCheckpoint.create({
      data: {
        organizationId: actor.organizationId,
        fromSequence,
        upToSequence,
        headHash: latestEvent.eventHash,
        signingKeyId: activePair.keyId,
        signatureAlgorithm: "Ed25519",
        signature,
        createdAt,
      },
    });

    return {
      checkpoint,
      publicKey: {
        keyId: activePair.keyId,
        algorithm: activePair.algorithm,
        publicKeyPem: activePair.publicKeyPem,
      },
    };
  }

  async listCheckpoints(actor: AuthenticatedHuman) {
    assertPermission(actor.role, "audit:read");
    return this.db.auditCheckpoint.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: { createdAt: "desc" },
    });
  }

  async getCheckpoint(actor: AuthenticatedHuman, checkpointId: string) {
    assertPermission(actor.role, "audit:read");
    const cp = await this.db.auditCheckpoint.findFirst({
      where: { id: checkpointId, organizationId: actor.organizationId },
    });
    if (!cp) {
      throw new NotFoundError("Audit checkpoint not found");
    }
    return cp;
  }

  async exportEvidenceBundle(
    actor: AuthenticatedHuman,
    checkpointId?: string
  ): Promise<AuditEvidenceBundle> {
    assertPermission(actor.role, "audit:read");

    const checkpointsRaw = checkpointId
      ? [await this.getCheckpoint(actor, checkpointId)]
      : await this.db.auditCheckpoint.findMany({
          where: { organizationId: actor.organizationId },
          orderBy: { upToSequence: "asc" },
        });

    const maxSeq =
      checkpointId && checkpointsRaw[0] ? checkpointsRaw[0].upToSequence : undefined;

    const eventsRaw = await this.db.auditEvent.findMany({
      where: {
        organizationId: actor.organizationId,
        ...(maxSeq !== undefined ? { sequenceNumber: { lte: maxSeq } } : {}),
      },
      orderBy: { sequenceNumber: "asc" },
    });

    const keyIds = [...new Set(checkpointsRaw.map((c) => c.signingKeyId))];
    const dbKeys =
      keyIds.length > 0
        ? await this.db.auditSigningKey.findMany({
            where: { keyId: { in: keyIds } },
          })
        : [];

    const publicKeysByKeyId: Record<string, string> = {};
    for (const k of dbKeys) {
      publicKeysByKeyId[k.keyId] = k.publicKeyPem;
    }

    const events: StoredAuditEvent[] = eventsRaw.map((e) => ({
      id: e.id,
      organizationId: e.organizationId,
      sequenceNumber: e.sequenceNumber,
      eventType: e.eventType,
      actorType: e.actorType,
      actorId: e.actorId,
      resourceType: e.resourceType,
      resourceId: e.resourceId,
      payload: e.payloadJson as Record<string, unknown>,
      createdAtIso: e.createdAt.toISOString(),
      previousHash: e.previousHash,
      eventHash: e.eventHash,
    }));

    const checkpoints: StoredEd25519Checkpoint[] = checkpointsRaw.map((c) => ({
      id: c.id,
      organizationId: c.organizationId,
      fromSequence: c.fromSequence,
      upToSequence: c.upToSequence,
      headHash: c.headHash,
      createdAtIso: c.createdAt.toISOString(),
      signingKeyId: c.signingKeyId,
      signatureAlgorithm: "Ed25519",
      signature: c.signature,
    }));

    return {
      events,
      checkpoints,
      publicKeysByKeyId,
      expectedEventCount: maxSeq ?? events.length,
    };
  }

  async verifyOrganizationAudit(
    actor: AuthenticatedHuman,
    checkpointId?: string
  ): Promise<{
    report: AuditEvidenceVerificationReport;
    bundleSummary: { events: number; checkpoints: number; signingKeys: string[] };
  }> {
    assertPermission(actor.role, "audit:verify");
    const bundle = await this.exportEvidenceBundle(actor, checkpointId);
    const report = verifyAuditEvidenceBundle(bundle);
    return {
      report,
      bundleSummary: {
        events: bundle.events.length,
        checkpoints: bundle.checkpoints.length,
        signingKeys: Object.keys(bundle.publicKeysByKeyId),
      },
    };
  }
}
