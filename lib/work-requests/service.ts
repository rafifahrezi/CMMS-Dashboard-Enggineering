import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import { getSelectableAsset } from "@/lib/assets/service";
import { recordAudit } from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import type { AuthContext } from "@/lib/types/auth";
import {
  CORRECTION_REASON_MIN,
  LOCKED_STATUSES,
  MAX_ATTACHMENTS_PER_WR,
  MAX_ATTACHMENT_SIZE_BYTES,
  NEXT_STATUS,
  PRIORITY_LABELS,
  wrNumber,
  type WrPriority,
  type WrStatus,
} from "@/lib/work-requests/rules";
import { wrScope } from "@/lib/work-requests/scope";
import {
  deleteAttachmentFile,
  readAttachmentFile,
  sanitizeOriginalName,
  sniffImageMime,
  validateAttachmentSize,
  writeAttachmentFile,
} from "@/lib/work-requests/attachments";
import type {
  ApproveWrInput,
  CreateWrInput,
  LinkAssetInput,
  MergeWrInput,
  RejectWrInput,
  UpdateWrInput,
  WrListFilters,
} from "@/lib/work-requests/schemas";

export type WrErrorCode =
  | "FORBIDDEN"
  | "SELF_APPROVAL"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "INVALID_LOCATION"
  | "ASSET_NOT_SELECTABLE"
  | "ASSET_BUILDING_MISMATCH"
  | "INVALID_TRANSITION"
  | "LOCKED"
  | "STALE"
  | "ATTACHMENT_LIMIT"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FILE_TYPE"
  | "EXPORT_LIMIT";

export type WrFailure = {
  ok: false;
  code: WrErrorCode;
  message?: string;
  details?: Record<string, unknown>;
};

export type WrResult<T> = { ok: true; data: T } | WrFailure;

const ERROR_STATUS: Record<WrErrorCode, number> = {
  FORBIDDEN: 403,
  SELF_APPROVAL: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 422,
  INVALID_LOCATION: 422,
  ASSET_NOT_SELECTABLE: 422,
  ASSET_BUILDING_MISMATCH: 422,
  INVALID_TRANSITION: 409,
  LOCKED: 409,
  STALE: 409,
  ATTACHMENT_LIMIT: 409,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_FILE_TYPE: 415,
  EXPORT_LIMIT: 422,
};

export function wrErrorResponse(result: WrFailure): Response {
  return Response.json(
    {
      error: {
        code: result.code,
        message: result.message ?? result.code,
        ...(result.details ? { details: result.details } : {}),
      },
    },
    { status: ERROR_STATUS[result.code] },
  );
}

function fail(
  code: WrErrorCode,
  message?: string,
  details?: Record<string, unknown>,
): WrFailure {
  return {
    ok: false,
    code,
    ...(message ? { message } : {}),
    ...(details ? { details } : {}),
  };
}

function can(actor: AuthContext, permission: string): boolean {
  return hasPermission(actor, permission);
}

function metaFields(meta: Partial<AuditMeta> | undefined) {
  return {
    requestId: meta?.requestId ?? null,
    ipAddress: meta?.ipAddress ?? null,
    userAgent: meta?.userAgent ?? null,
  };
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

// ---------------------------------------------------------------------------
// Explicit DTO selects/mappers (never return raw Prisma rows or storageKey)
// ---------------------------------------------------------------------------

const listSelect = {
  id: true,
  requesterId: true,
  buildingId: true,
  floorId: true,
  roomId: true,
  assetId: true,
  locationNote: true,
  description: true,
  priority: true,
  status: true,
  decisionNote: true,
  triagedById: true,
  triagedAt: true,
  mergedIntoId: true,
  convertedWoId: true,
  convertedById: true,
  convertedAt: true,
  createdAt: true,
  updatedAt: true,
  requester: { select: { id: true, name: true } },
  triagedBy: { select: { id: true, name: true } },
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  floor: { select: { id: true, floorCode: true, floorName: true } },
  room: { select: { id: true, roomCode: true, roomName: true } },
  asset: { select: { id: true, assetCode: true, assetName: true } },
  _count: { select: { attachments: true } },
} as const;

const detailSelect = {
  ...listSelect,
  attachments: {
    select: {
      id: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      uploadedById: true,
      createdAt: true,
      uploadedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  mergedInto: {
    select: { id: true, status: true, description: true },
  },
  duplicates: {
    select: { id: true, status: true, description: true, createdAt: true },
    orderBy: { createdAt: "desc" as const },
  },
} as const;

type ListRow = Prisma.WorkRequestGetPayload<{ select: typeof listSelect }>;
type DetailRow = Prisma.WorkRequestGetPayload<{ select: typeof detailSelect }>;

function mapListRow(row: ListRow, viewerRole: AuthContext["role"]) {
  const base = {
    id: row.id,
    wrNumber: wrNumber(row.id),
    requesterId: row.requesterId,
    requester: row.requester,
    buildingId: row.buildingId,
    floorId: row.floorId,
    roomId: row.roomId,
    assetId: row.assetId,
    locationNote: row.locationNote,
    description: row.description,
    priority: row.priority,
    status: row.status,
    decisionNote: row.decisionNote,
    mergedIntoId: row.mergedIntoId,
    convertedWoId: row.convertedWoId,
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    floor: {
      id: row.floor.id,
      code: row.floor.floorCode,
      name: row.floor.floorName,
    },
    room: row.room
      ? {
          id: row.room.id,
          code: row.room.roomCode,
          name: row.room.roomName,
        }
      : null,
    asset: row.asset
      ? {
          id: row.asset.id,
          code: row.asset.assetCode,
          name: row.asset.assetName,
        }
      : null,
    attachmentCount: row._count.attachments,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
  if (viewerRole === "TECHNICIAN") return base;
  return {
    ...base,
    triagedById: row.triagedById,
    triagedBy: row.triagedBy,
    triagedAt: iso(row.triagedAt),
    convertedById: row.convertedById,
    convertedAt: iso(row.convertedAt),
  };
}

export type WrListDto = ReturnType<typeof mapListRow>;

export type WrDetailDto = WrListDto & {
  attachments: {
    id: number;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    uploadedById: number;
    uploadedBy: { id: number; name: string };
    createdAt: string;
  }[];
  mergedInto: { id: number; wrNumber: string; status: WrStatus; description: string } | null;
  duplicates: {
    id: number;
    wrNumber: string;
    status: WrStatus;
    description: string;
    createdAt: string;
  }[];
};

function mapDetailRow(row: DetailRow, viewerRole: AuthContext["role"]): WrDetailDto {
  return {
    ...mapListRow(row, viewerRole),
    attachments: row.attachments.map((att) => ({
      id: att.id,
      originalName: att.originalName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      uploadedById: att.uploadedById,
      uploadedBy: att.uploadedBy,
      createdAt: att.createdAt.toISOString(),
    })),
    mergedInto: row.mergedInto
      ? {
          id: row.mergedInto.id,
          wrNumber: wrNumber(row.mergedInto.id),
          status: row.mergedInto.status,
          description: row.mergedInto.description,
        }
      : null,
    duplicates: row.duplicates.map((dup) => ({
      id: dup.id,
      wrNumber: wrNumber(dup.id),
      status: dup.status,
      description: dup.description,
      createdAt: dup.createdAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Query builders
// ---------------------------------------------------------------------------

function jakartaStart(date: string): Date {
  return new Date(`${date}T00:00:00.000+07:00`);
}

function jakartaEndExclusive(date: string): Date {
  return new Date(jakartaStart(date).getTime() + 24 * 60 * 60 * 1000);
}

export function buildWrWhere(
  actor: AuthContext,
  filters: Partial<WrListFilters> = {},
): Prisma.WorkRequestWhereInput {
  const and: Prisma.WorkRequestWhereInput[] = [wrScope(actor)];
  if (filters.mine) and.push({ requesterId: actor.userId });
  if (filters.status !== undefined) and.push({ status: filters.status });
  if (filters.priority !== undefined) and.push({ priority: filters.priority });
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.floorId !== undefined) and.push({ floorId: filters.floorId });
  if (filters.roomId !== undefined) and.push({ roomId: filters.roomId });
  if (filters.assetId !== undefined) and.push({ assetId: filters.assetId });
  if (filters.q) {
    const q = filters.q;
    and.push({
      OR: [
        { description: { contains: q, mode: "insensitive" } },
        { locationNote: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (filters.from) {
    and.push({ createdAt: { gte: jakartaStart(filters.from) } });
  }
  if (filters.to) {
    and.push({ createdAt: { lt: jakartaEndExclusive(filters.to) } });
  }
  return { AND: and };
}

function orderByFor(
  sort: WrListFilters["sort"],
  order: "asc" | "desc",
): Prisma.WorkRequestOrderByWithRelationInput[] {
  const direction: Prisma.SortOrder = order;
  const primary: Prisma.WorkRequestOrderByWithRelationInput =
    sort === "priority"
      ? { priority: direction }
      : sort === "status"
        ? { status: direction }
        : { createdAt: direction };
  return [primary, { id: direction }];
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

type TxLike = Prisma.TransactionClient;

type LocationFields = {
  buildingId: number;
  floorId: number;
  roomId: number | null;
};

async function validateLocation(
  tx: TxLike,
  input: LocationFields,
  changed: { buildingId?: boolean; floorId?: boolean; roomId?: boolean } | null,
): Promise<WrFailure | null> {
  const requireActive = (field: keyof LocationFields) =>
    changed === null || changed[field] === true;

  const building = await tx.building.findUnique({
    where: { id: input.buildingId },
    select: { id: true, status: true },
  });
  if (!building) {
    return fail("INVALID_LOCATION", "Gedung tidak ditemukan", { field: "buildingId" });
  }
  if (requireActive("buildingId") && !building.status) {
    return fail("INVALID_LOCATION", "Gedung nonaktif", { field: "buildingId" });
  }

  const floor = await tx.floor.findUnique({
    where: { id: input.floorId },
    select: { id: true, buildingId: true, status: true },
  });
  if (!floor || floor.buildingId !== input.buildingId) {
    return fail("INVALID_LOCATION", "Lantai tidak sesuai dengan gedung", { field: "floorId" });
  }
  if (requireActive("floorId") && !floor.status) {
    return fail("INVALID_LOCATION", "Lantai nonaktif", { field: "floorId" });
  }

  if (input.roomId !== null) {
    const room = await tx.room.findUnique({
      where: { id: input.roomId },
      select: { id: true, floorId: true, status: true },
    });
    if (!room || room.floorId !== input.floorId) {
      return fail("INVALID_LOCATION", "Ruang tidak sesuai dengan lantai", { field: "roomId" });
    }
    if (requireActive("roomId") && !room.status) {
      return fail("INVALID_LOCATION", "Ruang nonaktif", { field: "roomId" });
    }
  }
  return null;
}

async function validateAssetForWr(
  actor: AuthContext,
  assetId: number,
  wrBuildingId: number,
): Promise<WrFailure | null> {
  const asset = await getSelectableAsset(actor, assetId);
  if (!asset) {
    return fail("ASSET_NOT_SELECTABLE", "Aset tidak dapat dipilih", { field: "assetId" });
  }
  if (asset.buildingId !== wrBuildingId) {
    return fail(
      "ASSET_BUILDING_MISMATCH",
      "Aset harus berada di gedung yang sama dengan Work Request",
      { field: "assetId" },
    );
  }
  return null;
}

async function validateLinkedAssetOnApprove(
  actor: AuthContext,
  assetId: number,
  wrBuildingId: number,
): Promise<WrFailure | null> {
  const asset = await getSelectableAsset(actor, assetId);
  if (!asset) {
    return fail("ASSET_NOT_SELECTABLE", "Aset yang ditautkan tidak lagi dapat dipilih", {
      field: "assetId",
    });
  }
  if (asset.buildingId !== wrBuildingId) {
    return fail("ASSET_BUILDING_MISMATCH", "Aset tidak berada di gedung Work Request", {
      field: "assetId",
    });
  }
  return null;
}

function transitionFailure(current: WrStatus, next: WrStatus): WrFailure {
  if (LOCKED_STATUSES.includes(current)) {
    return fail("LOCKED", `Work Request berstatus ${current} terkunci`);
  }
  if (!NEXT_STATUS[current].includes(next)) {
    return fail("INVALID_TRANSITION", `Transisi ${current} ke ${next} tidak diizinkan`);
  }
  return fail("INVALID_TRANSITION", "Transisi status tidak diizinkan");
}

// ---------------------------------------------------------------------------
// Read operations
// ---------------------------------------------------------------------------

export async function listWrs(
  actor: AuthContext,
  filters: WrListFilters,
): Promise<
  WrResult<{
    rows: WrListDto[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!can(actor, "wr:read")) return fail("FORBIDDEN");
  const where = buildWrWhere(actor, filters);
  const [total, rows] = await Promise.all([
    prisma.workRequest.count({ where }),
    prisma.workRequest.findMany({
      where,
      select: listSelect,
      orderBy: orderByFor(filters.sort, filters.order),
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: {
      rows: rows.map((row) => mapListRow(row, actor.role)),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

function asPriority(value: unknown): WrPriority | null {
  return typeof value === "string" && value in PRIORITY_LABELS
    ? (value as WrPriority)
    : null;
}

export async function getWr(
  actor: AuthContext,
  id: number,
): Promise<WrResult<WrDetailDto & { requestedPriority: WrPriority }>> {
  if (!can(actor, "wr:read")) return fail("FORBIDDEN");
  const row = await prisma.workRequest.findFirst({
    where: { AND: [wrScope(actor), { id }] },
    select: detailSelect,
  });
  if (!row) return fail("NOT_FOUND", "Work Request tidak ditemukan");
  // Prioritas awal tersimpan di oldValues audit WR_APPROVE (bukan halaman riwayat).
  const approval = await prisma.auditLog.findFirst({
    where: { entityType: "work_requests", entityId: String(row.id), action: "WR_APPROVE" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { oldValues: true },
  });
  const before = approval?.oldValues;
  const requestedPriority =
    before && typeof before === "object" && !Array.isArray(before)
      ? (asPriority((before as Record<string, unknown>).priority) ?? row.priority)
      : row.priority;
  return {
    ok: true,
    data: { ...mapDetailRow(row, actor.role), requestedPriority },
  };
}

export async function getWrHistory(
  actor: AuthContext,
  id: number,
  options: { page?: number; pageSize?: number } = {},
): Promise<
  WrResult<{
    rows: {
      id: number;
      action: string;
      actorName: string | null;
      createdAt: string;
      before: unknown;
      after: unknown;
      reason: string | null;
    }[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!can(actor, "wr:history")) return fail("FORBIDDEN");
  const wr = await prisma.workRequest.findFirst({
    where: { AND: [wrScope(actor), { id }] },
    select: { id: true },
  });
  if (!wr) return fail("NOT_FOUND", "Work Request tidak ditemukan");

  const page = options.page && options.page > 0 ? options.page : 1;
  const pageSize = Math.min(
    options.pageSize && options.pageSize > 0 ? options.pageSize : 20,
    50,
  );
  const where: Prisma.AuditLogWhereInput = {
    entityType: "work_requests",
    entityId: String(wr.id),
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        action: true,
        oldValues: true,
        newValues: true,
        reason: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
    }),
  ]);
  return {
    ok: true,
    data: {
      rows: rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorName: row.actor?.name ?? null,
        createdAt: row.createdAt.toISOString(),
        before: row.oldValues,
        after: row.newValues,
        reason: row.reason,
      })),
      total,
      page,
      pageSize,
    },
  };
}

export async function exportWrRows(
  actor: AuthContext,
  filters: WrListFilters,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<{ rows: string[][] }>> {
  if (!can(actor, "wr:export")) return fail("FORBIDDEN");
  const where = buildWrWhere(actor, filters);
  const total = await prisma.workRequest.count({ where });
  if (total > 10_000) {
    return fail(
      "EXPORT_LIMIT",
      "Hasil export lebih dari 10.000 baris. Persempit filter terlebih dahulu.",
    );
  }
  const rows = await prisma.workRequest.findMany({
    where,
    select: listSelect,
    orderBy: orderByFor(filters.sort, filters.order),
  });
  await recordAudit({
    actorUserId: actor.userId,
    action: "WR_EXPORT",
    module: "work_request",
    entityType: "work_requests",
    entityId: null,
    newValues: {
      filter: filters as unknown as Record<string, unknown>,
      rowCount: rows.length,
    },
    ...metaFields(meta),
  });
  return {
    ok: true,
    data: {
      rows: rows.map((row) => [
        wrNumber(row.id),
        row.createdAt.toISOString(),
        row.requester.name,
        row.building.buildingName,
        row.floor.floorName,
        row.room?.roomName ?? "",
        row.locationNote ?? "",
        row.asset?.assetCode ?? "",
        row.priority,
        row.status,
        row.decisionNote ?? "",
        row.triagedBy?.name ?? "",
        iso(row.triagedAt) ?? "",
        row.convertedWoId === null ? "" : String(row.convertedWoId),
        row.description,
      ]),
    },
  };
}

// ---------------------------------------------------------------------------
// Write operations
// ---------------------------------------------------------------------------

export async function createWr(
  actor: AuthContext,
  input: CreateWrInput,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:create")) return fail("FORBIDDEN");
  if (!actor.globalBuildingScope && !actor.buildingIds.includes(input.buildingId)) {
    return fail("INVALID_LOCATION", "Gedung di luar scope akses Anda", {
      field: "buildingId",
    });
  }

  const result = await prisma.$transaction(async (tx) => {
    const locationError = await validateLocation(
      tx,
      {
        buildingId: input.buildingId,
        floorId: input.floorId,
        roomId: input.roomId ?? null,
      },
      null,
    );
    if (locationError) return locationError;

    if (input.assetId !== undefined && input.assetId !== null) {
      const assetError = await validateAssetForWr(actor, input.assetId, input.buildingId);
      if (assetError) return assetError;
    }

    const created = await tx.workRequest.create({
      data: {
        requesterId: actor.userId,
        buildingId: input.buildingId,
        floorId: input.floorId,
        roomId: input.roomId ?? null,
        assetId: input.assetId ?? null,
        locationNote: input.locationNote ?? null,
        description: input.description,
        priority: input.priority,
        status: "NEW",
      },
      select: detailSelect,
    });
    const dto = mapDetailRow(created, actor.role);
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WR_CREATE",
        module: "work_request",
        entityType: "work_requests",
        entityId: created.id,
        newValues: {
          wrNumber: dto.wrNumber,
          requesterId: dto.requesterId,
          buildingId: dto.buildingId,
          floorId: dto.floorId,
          roomId: dto.roomId,
          assetId: dto.assetId,
          locationNote: dto.locationNote,
          description: dto.description,
          priority: dto.priority,
          status: dto.status,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: dto };
  });
  return result;
}

export async function updateWr(
  actor: AuthContext,
  id: number,
  input: UpdateWrInput,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  const isCorrector = can(actor, "wr:correct");
  const isOwnUpdater = can(actor, "wr:update-own");
  if (!isCorrector && !isOwnUpdater) return fail("FORBIDDEN");
  if (isCorrector) {
    const reason = input.correctionReason?.trim() ?? "";
    if (reason.length < CORRECTION_REASON_MIN) {
      return fail("INVALID_INPUT", "Alasan koreksi wajib diisi minimal 5 karakter", {
        field: "correctionReason",
      });
    }
  } else if (input.correctionReason !== undefined) {
    return fail("INVALID_INPUT", "Field correctionReason tidak diizinkan", {
      field: "correctionReason",
    });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.workRequest.findFirst({
        where: { AND: [wrScope(actor), { id }] },
        select: {
          id: true,
          requesterId: true,
          buildingId: true,
          floorId: true,
          roomId: true,
          assetId: true,
          locationNote: true,
          description: true,
          priority: true,
          status: true,
          updatedAt: true,
        },
      });
      if (!existing) return fail("NOT_FOUND", "Work Request tidak ditemukan");

      if (isCorrector) {
        if (existing.status === "CONVERTED") {
          return fail("LOCKED", "Work Request CONVERTED tidak dapat dikoreksi");
        }
      } else {
        if (existing.requesterId !== actor.userId) {
          return fail("FORBIDDEN", "Hanya pembuat yang dapat mengubah Work Request ini");
        }
        if (existing.status === "NEW") {
          // allowed
        } else if (LOCKED_STATUSES.includes(existing.status)) {
          return fail("LOCKED", `Work Request berstatus ${existing.status} terkunci`);
        } else {
          return fail(
            "INVALID_TRANSITION",
            "Work Request hanya dapat diubah oleh pembuat saat berstatus NEW",
          );
        }
      }

      const nextBuildingId = input.buildingId ?? existing.buildingId;
      const nextFloorId = input.floorId ?? existing.floorId;
      const nextRoomId =
        input.roomId !== undefined ? input.roomId : existing.roomId;
      const nextAssetId =
        input.assetId !== undefined ? input.assetId : existing.assetId;
      const nextDescription = input.description ?? existing.description;
      const nextPriority = input.priority ?? existing.priority;
      const nextLocationNote =
        input.locationNote !== undefined
          ? input.locationNote
          : existing.locationNote;

      const buildingChanged =
        input.buildingId !== undefined && input.buildingId !== existing.buildingId;
      const floorChanged =
        input.floorId !== undefined && input.floorId !== existing.floorId;
      const roomChanged =
        input.roomId !== undefined && input.roomId !== existing.roomId;
      const locationChanged = buildingChanged || floorChanged || roomChanged;
      if (locationChanged) {
        if (
          buildingChanged &&
          !actor.globalBuildingScope &&
          !actor.buildingIds.includes(nextBuildingId)
        ) {
          return fail("INVALID_LOCATION", "Gedung di luar scope akses Anda", {
            field: "buildingId",
          });
        }
        const locationError = await validateLocation(
          tx,
          {
            buildingId: nextBuildingId,
            floorId: nextFloorId,
            roomId: nextRoomId,
          },
          {
            buildingId: buildingChanged,
            floorId: floorChanged,
            roomId: roomChanged,
          },
        );
        if (locationError) return locationError;
      }

      if (input.assetId !== undefined && input.assetId !== existing.assetId) {
        if (input.assetId !== null) {
          const assetError = await validateAssetForWr(actor, input.assetId, nextBuildingId);
          if (assetError) return assetError;
        }
      } else if (
        locationChanged &&
        existing.assetId !== null &&
        nextBuildingId !== existing.buildingId
      ) {
        const assetError = await validateAssetForWr(actor, existing.assetId, nextBuildingId);
        if (assetError) return assetError;
      }

      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const data: Prisma.WorkRequestUncheckedUpdateManyInput = {};
      const record = (field: string, oldValue: unknown, newValue: unknown) => {
        if (oldValue !== newValue) {
          before[field] = oldValue;
          after[field] = newValue;
          (data as Record<string, unknown>)[field] = newValue;
        }
      };

      record("buildingId", existing.buildingId, nextBuildingId);
      record("floorId", existing.floorId, nextFloorId);
      record("roomId", existing.roomId, nextRoomId);
      record("assetId", existing.assetId, nextAssetId);
      record("locationNote", existing.locationNote, nextLocationNote);
      record("description", existing.description, nextDescription);
      record("priority", existing.priority, nextPriority);

      if (Object.keys(after).length === 0) {
        const unchanged = await tx.workRequest.findUniqueOrThrow({
          where: { id: existing.id },
          select: detailSelect,
        });
        return { ok: true as const, data: mapDetailRow(unchanged, actor.role) };
      }

      const updateResult = await tx.workRequest.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
          updatedAt: new Date(input.updatedAt),
        },
        data,
      });
      if (updateResult.count === 0) {
        return fail(
          "STALE",
          "Permintaan telah berubah. Muat ulang sebelum melanjutkan.",
        );
      }
      const updated = await tx.workRequest.findUniqueOrThrow({
        where: { id: existing.id },
        select: detailSelect,
      });
      const dto = mapDetailRow(updated, actor.role);
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: isCorrector ? "WR_CORRECT" : "WR_UPDATE",
          module: "work_request",
          entityType: "work_requests",
          entityId: existing.id,
          oldValues: before,
          newValues: after,
          ...(input.correctionReason ? { reason: input.correctionReason } : {}),
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: dto };
    });
    return result;
  } catch (error) {
    const mapped = mapWriteError(error);
    if (mapped) return mapped;
    throw error;
  }
}

function mapWriteError(error: unknown): WrFailure | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  ) {
    return fail("INVALID_INPUT", "Data duplikat");
  }
  return null;
}

export async function approveWr(
  actor: AuthContext,
  id: number,
  input: ApproveWrInput,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:triage")) return fail("FORBIDDEN");
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.workRequest.findFirst({
      where: { AND: [wrScope(actor), { id }] },
      select: {
        id: true,
        requesterId: true,
        buildingId: true,
        assetId: true,
        status: true,
        priority: true,
        decisionNote: true,
      },
    });
    if (!existing) return fail("NOT_FOUND", "Work Request tidak ditemukan");
    if (existing.requesterId === actor.userId && actor.role !== "ADMIN") {
      return fail("SELF_APPROVAL", "Pembuat tidak dapat menyetujui Work Request sendiri");
    }
    if (existing.status !== "NEW") {
      return transitionFailure(existing.status, "APPROVED");
    }
    if (existing.assetId !== null) {
      const assetError = await validateLinkedAssetOnApprove(
        actor,
        existing.assetId,
        existing.buildingId,
      );
      if (assetError) return assetError;
    }

    const now = new Date();
    const nextPriority = input.priority ?? existing.priority;
    const updateResult = await tx.workRequest.updateMany({
      where: { id: existing.id, status: "NEW" },
      data: {
        status: "APPROVED",
        priority: nextPriority,
        decisionNote:
          input.note !== undefined ? input.note : existing.decisionNote,
        triagedById: actor.userId,
        triagedAt: now,
      },
    });
    if (updateResult.count === 0) {
      return fail("STALE", "Permintaan telah berubah. Muat ulang sebelum melanjutkan.");
    }
    const updated = await tx.workRequest.findUniqueOrThrow({
      where: { id: existing.id },
      select: detailSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WR_APPROVE",
        module: "work_request",
        entityType: "work_requests",
        entityId: existing.id,
        oldValues: { status: existing.status, priority: existing.priority },
        newValues: {
          status: "APPROVED",
          priority: nextPriority,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
        ...(input.note ? { reason: input.note } : {}),
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapDetailRow(updated, actor.role) };
  });
  return result;
}

export async function rejectWr(
  actor: AuthContext,
  id: number,
  input: RejectWrInput,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:triage")) return fail("FORBIDDEN");
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.workRequest.findFirst({
      where: { AND: [wrScope(actor), { id }] },
      select: { id: true, status: true },
    });
    if (!existing) return fail("NOT_FOUND", "Work Request tidak ditemukan");
    if (existing.status !== "NEW" && existing.status !== "APPROVED") {
      return transitionFailure(existing.status, "REJECTED");
    }
    const now = new Date();
    const updateResult = await tx.workRequest.updateMany({
      where: { id: existing.id, status: existing.status },
      data: {
        status: "REJECTED",
        decisionNote: input.reason,
        triagedById: actor.userId,
        triagedAt: now,
      },
    });
    if (updateResult.count === 0) {
      return fail("STALE", "Permintaan telah berubah. Muat ulang sebelum melanjutkan.");
    }
    const updated = await tx.workRequest.findUniqueOrThrow({
      where: { id: existing.id },
      select: detailSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WR_REJECT",
        module: "work_request",
        entityType: "work_requests",
        entityId: existing.id,
        oldValues: { status: existing.status },
        newValues: { status: "REJECTED", reason: input.reason },
        reason: input.reason,
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapDetailRow(updated, actor.role) };
  });
  return result;
}

export async function mergeWr(
  actor: AuthContext,
  id: number,
  input: MergeWrInput,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:triage")) return fail("FORBIDDEN");
  if (input.targetId === id) {
    return fail("INVALID_TRANSITION", "Work Request tidak dapat digabung ke dirinya sendiri");
  }
  const result = await prisma.$transaction(async (tx) => {
    const source = await tx.workRequest.findFirst({
      where: { AND: [wrScope(actor), { id }] },
      select: { id: true, status: true, buildingId: true },
    });
    if (!source) return fail("NOT_FOUND", "Work Request tidak ditemukan");
    if (source.status !== "NEW") {
      return transitionFailure(source.status, "MERGED");
    }
    const target = await tx.workRequest.findFirst({
      where: { AND: [wrScope(actor), { id: input.targetId }] },
      select: { id: true, status: true, buildingId: true },
    });
    if (!target) return fail("NOT_FOUND", "Work Request target tidak ditemukan");
    if (target.buildingId !== source.buildingId) {
      return fail("INVALID_INPUT", "Target gabung harus berada di gedung yang sama", {
        field: "targetId",
      });
    }
    if (!["NEW", "APPROVED", "CONVERTED"].includes(target.status)) {
      return fail("INVALID_TRANSITION", "Status Work Request target tidak dapat digabung", {
        field: "targetId",
      });
    }
    const now = new Date();
    const updateResult = await tx.workRequest.updateMany({
      where: { id: source.id, status: "NEW" },
      data: {
        status: "MERGED",
        mergedIntoId: target.id,
        decisionNote: input.note ?? null,
        triagedById: actor.userId,
        triagedAt: now,
      },
    });
    if (updateResult.count === 0) {
      return fail("STALE", "Permintaan telah berubah. Muat ulang sebelum melanjutkan.");
    }
    const updated = await tx.workRequest.findUniqueOrThrow({
      where: { id: source.id },
      select: detailSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WR_MERGE",
        module: "work_request",
        entityType: "work_requests",
        entityId: source.id,
        oldValues: { status: "NEW", mergedIntoId: null },
        newValues: { status: "MERGED", mergedIntoId: target.id },
        ...(input.note ? { reason: input.note } : {}),
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapDetailRow(updated, actor.role) };
  });
  return result;
}

export async function linkAsset(
  actor: AuthContext,
  id: number,
  input: LinkAssetInput,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:triage")) return fail("FORBIDDEN");
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.workRequest.findFirst({
      where: { AND: [wrScope(actor), { id }] },
      select: { id: true, status: true, buildingId: true, assetId: true },
    });
    if (!existing) return fail("NOT_FOUND", "Work Request tidak ditemukan");
    if (existing.status !== "NEW" && existing.status !== "APPROVED") {
      return transitionFailure(existing.status, existing.status);
    }
    if (input.assetId !== null) {
      const assetError = await validateAssetForWr(actor, input.assetId, existing.buildingId);
      if (assetError) return assetError;
    }
    const updateResult = await tx.workRequest.updateMany({
      where: { id: existing.id, status: existing.status },
      data: { assetId: input.assetId },
    });
    if (updateResult.count === 0) {
      return fail("STALE", "Permintaan telah berubah. Muat ulang sebelum melanjutkan.");
    }
    const updated = await tx.workRequest.findUniqueOrThrow({
      where: { id: existing.id },
      select: detailSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WR_ASSET_LINK",
        module: "work_request",
        entityType: "work_requests",
        entityId: existing.id,
        oldValues: { assetId: existing.assetId },
        newValues: { assetId: input.assetId },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapDetailRow(updated, actor.role) };
  });
  return result;
}

/**
 * Contract for the future Work Order module: caller opens the transaction,
 * creates the WO, then calls markConverted(tx, actor, wrId, woId) in the same
 * transaction so WR CONVERTED and WO creation commit or roll back together.
 */
export async function markConverted(
  tx: Prisma.TransactionClient,
  actor: AuthContext,
  wrId: number,
  woId: number,
  options?: Partial<AuditMeta> & { assetId?: number },
): Promise<WrResult<WrDetailDto>> {
  const meta = options;
  if (!can(actor, "wr:convert")) return fail("FORBIDDEN");
  const existing = await tx.workRequest.findFirst({
    where: { AND: [wrScope(actor), { id: wrId }] },
    select: { id: true, status: true, assetId: true },
  });
  if (!existing) return fail("NOT_FOUND", "Work Request tidak ditemukan");
  if (existing.status !== "APPROVED") {
    return transitionFailure(existing.status, "CONVERTED");
  }
  const updateResult = await tx.workRequest.updateMany({
    where: { id: existing.id, status: "APPROVED" },
    data: {
      status: "CONVERTED",
      convertedWoId: woId,
      convertedById: actor.userId,
      convertedAt: new Date(),
      ...(existing.assetId === null && options?.assetId !== undefined
        ? { assetId: options.assetId }
        : {}),
    },
  });
  if (updateResult.count === 0) {
    return fail("STALE", "Permintaan telah berubah. Muat ulang sebelum melanjutkan.");
  }
  const updated = await tx.workRequest.findUniqueOrThrow({
    where: { id: existing.id },
    select: detailSelect,
  });
  await recordAudit(
    {
      actorUserId: actor.userId,
      action: "WR_CONVERT",
      module: "work_request",
      entityType: "work_requests",
      entityId: existing.id,
      oldValues: { status: "APPROVED" },
      newValues: { status: "CONVERTED", convertedWoId: woId },
      ...metaFields(meta),
    },
    tx,
  );
  return { ok: true as const, data: mapDetailRow(updated, actor.role) };
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

export type WrAttachmentFile = {
  buffer: Buffer;
  originalName: string;
  declaredType?: string | null;
};

export async function addAttachment(
  actor: AuthContext,
  wrId: number,
  file: WrAttachmentFile,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:read")) return fail("FORBIDDEN");
  const existing = await prisma.workRequest.findFirst({
    where: { AND: [wrScope(actor), { id: wrId }] },
    select: { id: true, requesterId: true, status: true, _count: { select: { attachments: true } } },
  });
  if (!existing) return fail("NOT_FOUND", "Work Request tidak ditemukan");

  const isRequester = existing.requesterId === actor.userId;
  const isTriager = can(actor, "wr:triage");
  if (!isRequester && !isTriager) {
    return fail("FORBIDDEN", "Anda tidak dapat menambah lampiran pada Work Request ini");
  }
  if (isRequester) {
    if (existing.status !== "NEW") {
      if (LOCKED_STATUSES.includes(existing.status)) {
        return fail("LOCKED", `Work Request berstatus ${existing.status} terkunci`);
      }
      if (!isTriager) {
        return fail("INVALID_TRANSITION", "Lampiran hanya dapat ditambah saat status NEW");
      }
    }
  } else if (isTriager) {
    if (existing.status !== "NEW" && existing.status !== "APPROVED") {
      if (LOCKED_STATUSES.includes(existing.status)) {
        return fail("LOCKED", `Work Request berstatus ${existing.status} terkunci`);
      }
      return fail("INVALID_TRANSITION", "Lampiran hanya dapat ditambah saat NEW atau APPROVED");
    }
  }

  if (existing._count.attachments >= MAX_ATTACHMENTS_PER_WR) {
    return fail("ATTACHMENT_LIMIT", "Maksimum 5 lampiran per Work Request");
  }
  if (!validateAttachmentSize(file.buffer.length)) {
    return fail("FILE_TOO_LARGE", "Ukuran file maksimum 5 MB");
  }
  const mimeType = sniffImageMime(file.buffer);
  if (!mimeType) {
    return fail("UNSUPPORTED_FILE_TYPE", "File harus berupa JPEG, PNG, atau WEBP");
  }
  const originalName = sanitizeOriginalName(file.originalName);
  const storageKey = randomUUID();

  await writeAttachmentFile(storageKey, file.buffer);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const fresh = await tx.workRequest.findFirst({
        where: { AND: [wrScope(actor), { id: wrId }] },
        select: { id: true, status: true, _count: { select: { attachments: true } } },
      });
      if (!fresh) return fail("NOT_FOUND", "Work Request tidak ditemukan");
      if (fresh._count.attachments >= MAX_ATTACHMENTS_PER_WR) {
        return fail("ATTACHMENT_LIMIT", "Maksimum 5 lampiran per Work Request");
      }
      const canWrite =
        (isRequester && fresh.status === "NEW") ||
        (isTriager && (fresh.status === "NEW" || fresh.status === "APPROVED"));
      if (!canWrite) {
        if (LOCKED_STATUSES.includes(fresh.status)) {
          return fail("LOCKED", `Work Request berstatus ${fresh.status} terkunci`);
        }
        return fail("INVALID_TRANSITION", "Status Work Request tidak mengizinkan lampiran");
      }
      const attachment = await tx.wrAttachment.create({
        data: {
          wrId: fresh.id,
          storageKey,
          originalName,
          mimeType,
          sizeBytes: file.buffer.length,
          uploadedById: actor.userId,
        },
        select: { id: true },
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "WR_ATTACHMENT_ADD",
          module: "work_request",
          entityType: "work_requests",
          entityId: fresh.id,
          newValues: {
            attachmentId: attachment.id,
            originalName,
            mimeType,
            sizeBytes: file.buffer.length,
          },
          ...metaFields(meta),
        },
        tx,
      );
      const updated = await tx.workRequest.findUniqueOrThrow({
        where: { id: fresh.id },
        select: detailSelect,
      });
      return { ok: true as const, data: mapDetailRow(updated, actor.role) };
    });
    if (!result.ok) {
      await deleteAttachmentFile(storageKey);
    }
    return result;
  } catch (error) {
    await deleteAttachmentFile(storageKey).catch(() => undefined);
    throw error;
  }
}

export async function removeAttachment(
  actor: AuthContext,
  wrId: number,
  attachmentId: number,
  meta?: Partial<AuditMeta>,
): Promise<WrResult<WrDetailDto>> {
  if (!can(actor, "wr:read")) return fail("FORBIDDEN");
  type RemoveTxResult =
    | { ok: true; data: WrDetailDto; storageKey: string }
    | WrFailure;
  const result: RemoveTxResult = await prisma.$transaction(async (tx) => {
    const wr = await tx.workRequest.findFirst({
      where: { AND: [wrScope(actor), { id: wrId }] },
      select: { id: true, requesterId: true, status: true },
    });
    if (!wr) return fail("NOT_FOUND", "Work Request tidak ditemukan");
    const attachment = await tx.wrAttachment.findFirst({
      where: { id: attachmentId, wrId: wr.id },
      select: { id: true, storageKey: true, originalName: true, mimeType: true, sizeBytes: true },
    });
    if (!attachment) return fail("NOT_FOUND", "Lampiran tidak ditemukan");

    const isCorrector = can(actor, "wr:correct");
    const isRequester = wr.requesterId === actor.userId;
    if (wr.status === "CONVERTED") {
      return fail("LOCKED", "Work Request CONVERTED terkunci");
    }
    if (!(isCorrector || (isRequester && wr.status === "NEW"))) {
      if (isRequester) {
        return fail("INVALID_TRANSITION", "Lampiran hanya dapat dihapus saat status NEW");
      }
      return fail("FORBIDDEN", "Anda tidak dapat menghapus lampiran ini");
    }
    const deleted = await tx.wrAttachment.deleteMany({ where: { id: attachment.id, wrId: wr.id } });
    if (deleted.count === 0) {
      return fail("NOT_FOUND", "Lampiran tidak ditemukan");
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WR_ATTACHMENT_DELETE",
        module: "work_request",
        entityType: "work_requests",
        entityId: wr.id,
        oldValues: {
          attachmentId: attachment.id,
          originalName: attachment.originalName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
        },
        ...metaFields(meta),
      },
      tx,
    );
    const updated = await tx.workRequest.findUniqueOrThrow({
      where: { id: wr.id },
      select: detailSelect,
    });
    return { ok: true, data: mapDetailRow(updated, actor.role), storageKey: attachment.storageKey };
  });
  if (!result.ok) return result;
  await deleteAttachmentFile(result.storageKey).catch(() => undefined);
  return { ok: true, data: result.data };
}

export async function getAttachment(
  actor: AuthContext,
  wrId: number,
  attachmentId: number,
): Promise<
  WrResult<{
    buffer: Buffer;
    mimeType: string;
    originalName: string;
  }>
> {
  if (!can(actor, "wr:read")) return fail("FORBIDDEN");
  const wr = await prisma.workRequest.findFirst({
    where: { AND: [wrScope(actor), { id: wrId }] },
    select: { id: true },
  });
  if (!wr) return fail("NOT_FOUND", "Work Request tidak ditemukan");
  const attachment = await prisma.wrAttachment.findFirst({
    where: { id: attachmentId, wrId: wr.id },
    select: { storageKey: true, mimeType: true, originalName: true },
  });
  if (!attachment) return fail("NOT_FOUND", "Lampiran tidak ditemukan");
  try {
    const buffer = await readAttachmentFile(attachment.storageKey);
    return {
      ok: true,
      data: {
        buffer,
        mimeType: attachment.mimeType,
        originalName: attachment.originalName,
      },
    };
  } catch {
    return fail("NOT_FOUND", "File lampiran tidak ditemukan");
  }
}

// Keep size constant referenced for future route use.
export const WR_MAX_ATTACHMENT_SIZE_BYTES = MAX_ATTACHMENT_SIZE_BYTES;
