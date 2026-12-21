import { prisma } from "@/lib/prisma";
import type { Prisma, SecuritySeverity } from "@/generated/prisma/client";

type JsonInput = Record<string, unknown> | unknown[] | undefined;
type DbClient = Prisma.TransactionClient;

export type AuditInput = {
  actorUserId?: number | null;
  action: string;
  module: string;
  entityType?: string | null;
  entityId?: string | number | null;
  oldValues?: JsonInput;
  newValues?: JsonInput;
  reason?: string | null;
  result?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

function auditData(input: AuditInput): Prisma.AuditLogUncheckedCreateInput {
  return {
    actorUserId: input.actorUserId ?? null,
    action: input.action,
    module: input.module,
    entityType: input.entityType ?? null,
    entityId:
      input.entityId === null || input.entityId === undefined
        ? null
        : String(input.entityId),
    ...(input.oldValues !== undefined
      ? { oldValues: input.oldValues as Prisma.InputJsonValue }
      : {}),
    ...(input.newValues !== undefined
      ? { newValues: input.newValues as Prisma.InputJsonValue }
      : {}),
    reason: input.reason ?? null,
    result: input.result ?? "SUCCESS",
    requestId: input.requestId ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  };
}

/**
 * Append-only audit write. Pass a transaction client when the audit row must
 * commit or roll back together with the mutation it describes.
 */
export async function recordAudit(
  input: AuditInput,
  client?: DbClient,
): Promise<void> {
  const data = auditData(input);
  if (client) {
    await client.auditLog.create({ data });
    return;
  }
  await prisma.auditLog.create({ data });
}

export async function recordSecurityEvent(
  input: {
    userId?: number | null;
    eventType: string;
    severity?: SecuritySeverity;
    metadata?: JsonInput;
  },
  client?: DbClient,
): Promise<void> {
  const data = {
    userId: input.userId ?? null,
    eventType: input.eventType,
    severity: input.severity ?? "INFO",
    ...(input.metadata !== undefined
      ? { metadata: input.metadata as Prisma.InputJsonValue }
      : {}),
  };
  if (client) {
    await client.securityEvent.create({ data });
    return;
  }
  await prisma.securityEvent.create({ data });
}

export async function recordSessionEvent(
  input: {
    sessionId: number;
    userId: number;
    eventType: string;
    metadata?: JsonInput;
  },
  client?: DbClient,
): Promise<void> {
  const data = {
    sessionId: input.sessionId,
    userId: input.userId,
    eventType: input.eventType,
    ...(input.metadata !== undefined
      ? { metadata: input.metadata as Prisma.InputJsonValue }
      : {}),
  };
  if (client) {
    await client.sessionEvent.create({ data });
    return;
  }
  await prisma.sessionEvent.create({ data });
}
