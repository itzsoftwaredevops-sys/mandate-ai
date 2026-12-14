import type { Prisma, PrismaClient } from "@prisma/client";
import { computeAuditEventHash, GENESIS_HASH } from "@mandate/audit-engine";

export interface AppendAuditEventInput {
  organizationId: string;
  eventType: string;
  actorType: "USER" | "AGENT" | "SYSTEM";
  actorId: string;
  resourceType: string;
  resourceId: string;
  payload: Record<string, unknown>;
}

/**
 * Appends a tamper-evident hash-chained audit event within an organization.
 * Retries safely on sequence-number contention under concurrent writes.
 */
export async function appendAuditEvent(
  db: PrismaClient,
  input: AppendAuditEventInput
): Promise<{ id: string; sequenceNumber: number; eventHash: string }> {
  const maxAttempts = 5;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const latest = await tx.auditEvent.findFirst({
          where: { organizationId: input.organizationId },
          orderBy: { sequenceNumber: "desc" },
          select: { sequenceNumber: true, eventHash: true },
        });

        const sequenceNumber = (latest?.sequenceNumber ?? 0) + 1;
        const previousHash = latest?.eventHash ?? GENESIS_HASH;
        const createdAt = new Date();
        const createdAtIso = createdAt.toISOString();

        const eventHash = computeAuditEventHash({
          organizationId: input.organizationId,
          sequenceNumber,
          eventType: input.eventType,
          actorType: input.actorType,
          actorId: input.actorId,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          payload: input.payload,
          createdAtIso,
          previousHash,
        });

        const created = await tx.auditEvent.create({
          data: {
            organizationId: input.organizationId,
            sequenceNumber,
            eventType: input.eventType,
            actorType: input.actorType,
            actorId: input.actorId,
            resourceType: input.resourceType,
            resourceId: input.resourceId,
            payloadJson: input.payload as Prisma.InputJsonValue,
            previousHash,
            eventHash,
            createdAt,
          },
          select: { id: true, sequenceNumber: true, eventHash: true },
        });

        return created;
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "P2002" && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Failed to append audit event after concurrency retries");
}
