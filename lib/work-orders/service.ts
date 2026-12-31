import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import { getSelectableAsset } from "@/lib/assets/service";
import { recordAudit } from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import type { AuthContext } from "@/lib/types/auth";
import { getWr, markConverted } from "@/lib/work-requests/service";
import {
  ApprovalConfigError,
  isSatisfied,
  requiredRoles,
  resetRejectedApprovals,
  syncApprovals,
  type ApprovalRow,
} from "@/lib/work-orders/approval";
import {
  ASSIGNABLE_STATUSES,
  COMPLETION_NOTE_MIN,
  CORRECTION_REASON_MIN,
  EDITABLE_PLANNER_STATUSES,
  EXECUTION_STATUSES,
  MAX_ATTACHMENTS_BY_KIND,
  MAX_ATTACHMENTS_PER_WO,
  OPEN_STATUSES,
  PHOTO_RULES,
  REASON_MIN,
  STATUS_LABELS,
  TERMINAL_STATUSES,
  findTransition,
  parseWoNumber,
  woNumber,
  type WoApprovalRole,
  type WoPhotoKind,
  type WoPriority,
  type WoStatus,
  type WoType,
} from "@/lib/work-orders/rules";
import { woScope } from "@/lib/work-orders/scope";
import { consumeStockTx, returnStockTx } from "@/lib/inventory/service";
import {
  deleteAttachmentFile,
  readAttachmentFile,
  sanitizeOriginalName,
  sniffImageMime,
  validateAttachmentSize,
  writeAttachmentFile,
} from "@/lib/work-orders/attachments";
import type {
  ApprovalDecisionInput,
  AssignWoInput,
  ConvertWoInput,
  CorrectWoInput,
  CreateWoInput,
  TaskCreateInput,
  TaskUpdateInput,
  TransitionInput,
  UpdateWoInput,
  WoListFilters,
} from "@/lib/work-orders/schemas";

export type WoErrorCode =
  | "FORBIDDEN"
  | "SELF_APPROVAL"
  | "WRONG_APPROVER_ROLE"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "ASSET_NOT_SELECTABLE"
  | "ASSET_REQUIRED"
  | "ASSET_BUILDING_MISMATCH"
  | "INVALID_ASSIGNEE"
  | "REQUIREMENTS_INCOMPLETE"
  | "INVALID_TRANSITION"
  | "LOCKED"
  | "STALE"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_NOT_PENDING"
  | "WR_ALREADY_CONVERTED"
  | "DUPLICATE_PM_WINDOW"
  | "ATTACHMENT_LIMIT"
  | "INSUFFICIENT_STOCK"
  | "PART_INACTIVE"
  | "INVALID_STATE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FILE_TYPE"
  | "CONFIG_ERROR";

export type WoFailure = {
  ok: false;
  code: WoErrorCode;
  message?: string;
  details?: Record<string, unknown>;
};

export type WoResult<T> = { ok: true; data: T } | WoFailure;

const ERROR_STATUS: Record<WoErrorCode, number> = {
  FORBIDDEN: 403,
  SELF_APPROVAL: 403,
  WRONG_APPROVER_ROLE: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 422,
  ASSET_NOT_SELECTABLE: 422,
  ASSET_REQUIRED: 422,
  ASSET_BUILDING_MISMATCH: 422,
  INVALID_ASSIGNEE: 422,
  REQUIREMENTS_INCOMPLETE: 422,
  INVALID_TRANSITION: 409,
  LOCKED: 409,
  STALE: 409,
  APPROVAL_REQUIRED: 409,
  APPROVAL_NOT_PENDING: 409,
  WR_ALREADY_CONVERTED: 409,
  DUPLICATE_PM_WINDOW: 409,
  ATTACHMENT_LIMIT: 409,
  INSUFFICIENT_STOCK: 409,
  PART_INACTIVE: 409,
  INVALID_STATE: 409,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_FILE_TYPE: 415,
  CONFIG_ERROR: 500,
};

export function woErrorResponse(result: WoFailure): Response {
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
  code: WoErrorCode,
  message?: string,
  details?: Record<string, unknown>,
): WoFailure {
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

function decimalStr(value: Prisma.Decimal | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toFixed(2);
}

function toDecimalOrNull(
  value: string | null | undefined,
): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  return new Prisma.Decimal(value);
}

function sameDecimal(
  a: Prisma.Decimal | null | undefined,
  b: Prisma.Decimal | null | undefined,
): boolean {
  const left = a ?? null;
  const right = b ?? null;
  if (left === null || right === null) return left === right;
  return left.equals(right);
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === code
  );
}

class TxAbort extends Error {
  failure: WoFailure;
  constructor(failure: WoFailure) {
    super("TX_ABORT");
    this.failure = failure;
  }
}

// ---------------------------------------------------------------------------
// DTO selects/mappers (never return raw rows, storageKey or unauthorized costs)
// ---------------------------------------------------------------------------

const listSelect = {
  id: true,
  type: true,
  title: true,
  description: true,
  assetId: true,
  buildingId: true,
  wrId: true,
  pmScheduleId: true,
  pmDueDate: true,
  pmTemplateVersion: true,
  assigneeId: true,
  createdById: true,
  priority: true,
  status: true,
  isEmergency: true,
  requiresShutdown: true,
  estimatedCost: true,
  actualCost: true,
  dueAt: true,
  startedAt: true,
  doneAt: true,
  verifiedAt: true,
  verifiedById: true,
  closedAt: true,
  closedById: true,
  cancelledAt: true,
  cancelReason: true,
  waitingReason: true,
  completionNote: true,
  reworkCount: true,
  createdAt: true,
  updatedAt: true,
  asset: {
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      status: true,
      floorId: true,
      roomId: true,
      floor: { select: { id: true, floorCode: true, floorName: true } },
      room: { select: { id: true, roomCode: true, roomName: true } },
      equipmentType: { select: { equipmentFamily: true } },
    },
  },
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  assignee: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  verifiedBy: { select: { id: true, name: true } },
  closedBy: { select: { id: true, name: true } },
  wr: { select: { id: true, status: true, description: true } },
} as const;

const detailSelect = {
  ...listSelect,
  tasks: {
    select: {
      id: true,
      seq: true,
      description: true,
      isRequired: true,
      isDone: true,
      doneAt: true,
      doneById: true,
      note: true,
      doneBy: { select: { id: true, name: true } },
    },
    orderBy: { seq: "asc" as const },
  },
  attachments: {
    select: {
      id: true,
      kind: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      uploadedById: true,
      createdAt: true,
      uploadedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  statusLogs: {
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      actorId: true,
      reason: true,
      createdAt: true,
      actor: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  approvals: {
    select: {
      id: true,
      requiredRole: true,
      status: true,
      decidedById: true,
      decidedAt: true,
      note: true,
      createdAt: true,
      decidedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  partsUsed: {
    select: {
      id: true,
      partId: true,
      buildingId: true,
      qty: true,
      createdById: true,
      createdAt: true,
      updatedAt: true,
      part: { select: { id: true, code: true, name: true, unit: true } },
      building: {
        select: { id: true, buildingCode: true, buildingName: true },
      },
      createdBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
} as const;

type ListRow = Prisma.WorkOrderGetPayload<{ select: typeof listSelect }>;
type DetailRow = Prisma.WorkOrderGetPayload<{ select: typeof detailSelect }>;

function mapListRow(row: ListRow, canReadCost: boolean) {
  const base = {
    id: row.id,
    woNumber: woNumber(row.id),
    type: row.type,
    title: row.title,
    description: row.description,
    assetId: row.assetId,
    buildingId: row.buildingId,
    wrId: row.wrId,
    pmScheduleId: row.pmScheduleId,
    pmDueDate: iso(row.pmDueDate),
    pmTemplateVersion: row.pmTemplateVersion,
    assigneeId: row.assigneeId,
    createdById: row.createdById,
    priority: row.priority,
    status: row.status,
    isEmergency: row.isEmergency,
    requiresShutdown: row.requiresShutdown,
    dueAt: iso(row.dueAt),
    startedAt: iso(row.startedAt),
    doneAt: iso(row.doneAt),
    verifiedAt: iso(row.verifiedAt),
    verifiedById: row.verifiedById,
    closedAt: iso(row.closedAt),
    closedById: row.closedById,
    cancelledAt: iso(row.cancelledAt),
    cancelReason: row.cancelReason,
    waitingReason: row.waitingReason,
    completionNote: row.completionNote,
    reworkCount: row.reworkCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    asset: {
      id: row.asset.id,
      code: row.asset.assetCode,
      name: row.asset.assetName,
      status: row.asset.status,
      equipmentFamily: row.asset.equipmentType.equipmentFamily,
      floorId: row.asset.floorId,
      roomId: row.asset.roomId,
      floor: {
        id: row.asset.floor.id,
        code: row.asset.floor.floorCode,
        name: row.asset.floor.floorName,
      },
      room: row.asset.room
        ? {
            id: row.asset.room.id,
            code: row.asset.room.roomCode,
            name: row.asset.room.roomName,
          }
        : null,
    },
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    assignee: row.assignee,
    createdBy: row.createdBy,
    verifiedBy: row.verifiedBy,
    closedBy: row.closedBy,
    wr: row.wr
      ? {
          id: row.wr.id,
          wrNumber: `WR-${String(row.wr.id).padStart(6, "0")}`,
          status: row.wr.status,
          description: row.wr.description,
        }
      : null,
  };
  if (!canReadCost) return base;
  return {
    ...base,
    estimatedCost: decimalStr(row.estimatedCost),
    actualCost: decimalStr(row.actualCost),
  };
}

export type WoListDto = ReturnType<typeof mapListRow>;

function mapDetailRow(row: DetailRow, canReadCost: boolean) {
  const base = mapListRow(row, canReadCost);
  const detail = {
    ...base,
    tasks: row.tasks.map((task) => ({
      id: task.id,
      seq: task.seq,
      description: task.description,
      isRequired: task.isRequired,
      isDone: task.isDone,
      doneAt: iso(task.doneAt),
      doneById: task.doneById,
      note: task.note,
      doneBy: task.doneBy,
    })),
    attachments: row.attachments.map((att) => ({
      id: att.id,
      kind: att.kind,
      originalName: att.originalName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      uploadedById: att.uploadedById,
      uploadedBy: att.uploadedBy,
      createdAt: att.createdAt.toISOString(),
    })),
    statusLogs: row.statusLogs.map((log) => ({
      id: log.id,
      fromStatus: log.fromStatus,
      toStatus: log.toStatus,
      actorId: log.actorId,
      actor: log.actor,
      reason: log.reason,
      createdAt: log.createdAt.toISOString(),
    })),
    partsUsed: row.partsUsed.map((part) => ({
      id: part.id,
      partId: part.partId,
      buildingId: part.buildingId,
      qty: part.qty,
      createdById: part.createdById,
      createdAt: part.createdAt.toISOString(),
      updatedAt: part.updatedAt.toISOString(),
      part: part.part,
      building: {
        id: part.building.id,
        code: part.building.buildingCode,
        name: part.building.buildingName,
      },
      createdBy: part.createdBy,
    })),
  };
  if (!canReadCost) return detail;
  return {
    ...detail,
    approvals: row.approvals.map((approval) => ({
      id: approval.id,
      requiredRole: approval.requiredRole as WoApprovalRole,
      status: approval.status,
      decidedById: approval.decidedById,
      decidedAt: iso(approval.decidedAt),
      note: approval.note,
      createdAt: approval.createdAt.toISOString(),
      decidedBy: approval.decidedBy,
    })),
  };
}

export type WoDetailDto = ReturnType<typeof mapDetailRow>;

async function fetchDetail(
  tx: Prisma.TransactionClient | typeof prisma,
  id: number,
  canReadCost: boolean,
): Promise<WoDetailDto> {
  const row = await tx.workOrder.findUniqueOrThrow({
    where: { id },
    select: detailSelect,
  });
  return mapDetailRow(row, canReadCost);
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

async function buildWoWhere(
  actor: AuthContext,
  filters: Partial<WoListFilters> = {},
): Promise<Prisma.WorkOrderWhereInput> {
  const and: Prisma.WorkOrderWhereInput[] = [await woScope(actor)];
  if (filters.mine) and.push({ assigneeId: actor.userId });
  if (filters.status && filters.status.length > 0) {
    and.push({ status: { in: filters.status } });
  }
  if (filters.type) and.push({ type: filters.type });
  if (filters.priority) and.push({ priority: filters.priority });
  if (filters.buildingId !== undefined)
    and.push({ buildingId: filters.buildingId });
  if (filters.assetId !== undefined) and.push({ assetId: filters.assetId });
  if (filters.assigneeId !== undefined)
    and.push({ assigneeId: filters.assigneeId });
  if (filters.overdue) {
    and.push({ dueAt: { lt: new Date() }, status: { in: [...OPEN_STATUSES] } });
  }
  if (filters.awaitingMyApproval) {
    const approverRole =
      actor.role === "CHIEF" || actor.role === "BUILDING_MANAGER"
        ? actor.role
        : null;
    if (!approverRole) {
      and.push({ id: { in: [] } });
    } else {
      and.push({
        approvals: { some: { status: "PENDING", requiredRole: approverRole } },
      });
    }
  }
  if (filters.q) {
    const q = filters.q;
    const parsedId =
      parseWoNumber(q) ?? (/^\d+$/.test(q) ? Number.parseInt(q, 10) : null);
    const or: Prisma.WorkOrderWhereInput[] = [
      { title: { contains: q, mode: "insensitive" } },
      { asset: { assetCode: { contains: q, mode: "insensitive" } } },
    ];
    if (parsedId !== null && parsedId > 0) or.push({ id: parsedId });
    and.push({ OR: or });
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
  sort: WoListFilters["sort"],
  order: "asc" | "desc",
): Prisma.WorkOrderOrderByWithRelationInput[] {
  const direction: Prisma.SortOrder = order;
  const primary: Prisma.WorkOrderOrderByWithRelationInput =
    sort === "dueAt"
      ? { dueAt: direction }
      : sort === "priority"
        ? { priority: direction }
        : sort === "status"
          ? { status: direction }
          : { createdAt: direction };
  return [primary, { id: direction }];
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

type Tx = Prisma.TransactionClient;

function validateAssigneeTx(tx: Tx, buildingId: number, assigneeId: number) {
  return tx.user.findFirst({
    where: {
      id: assigneeId,
      isActive: true,
      role: { code: "TECHNICIAN" },
      buildings: { some: { buildingId } },
    },
    select: { id: true },
  });
}

function parseOptionalDate(value: string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

async function logStatus(
  tx: Tx,
  woId: number,
  fromStatus: WoStatus | null,
  toStatus: WoStatus,
  actorId: number,
  reason: string | null = null,
): Promise<void> {
  await tx.woStatusLog.create({
    data: { woId, fromStatus, toStatus, actorId, reason },
  });
}

function configFailure(): WoFailure {
  return fail("CONFIG_ERROR", "Konfigurasi persetujuan Work Order tidak valid");
}

async function validateSelectedAsset(
  actor: AuthContext,
  assetId: number,
  type: WoType,
): Promise<
  | {
      ok: true;
      asset: {
        id: number;
        assetCode: string;
        assetName: string;
        buildingId: number;
        status: string;
      };
    }
  | { ok: false; failure: WoFailure }
> {
  const asset = await getSelectableAsset(actor, assetId);
  if (!asset) {
    return {
      ok: false,
      failure: fail("ASSET_NOT_SELECTABLE", "Aset tidak dapat dipilih", {
        field: "assetId",
      }),
    };
  }
  if (type === "PM" && asset.status !== "ACTIVE") {
    return {
      ok: false,
      failure: fail(
        "ASSET_NOT_SELECTABLE",
        "WO Preventive hanya untuk aset ACTIVE",
        {
          field: "assetId",
        },
      ),
    };
  }
  return { ok: true, asset };
}

function approvalMissingFor(
  wo: {
    requiresShutdown: boolean;
    estimatedCost: Prisma.Decimal | null;
    actualCost: Prisma.Decimal | null;
  },
  approvals: readonly ApprovalRow[],
): WoApprovalRole[] {
  return isSatisfied(wo, approvals).missing;
}

// ---------------------------------------------------------------------------
// Read operations
// ---------------------------------------------------------------------------

export async function listWos(
  actor: AuthContext,
  filters: WoListFilters,
): Promise<
  WoResult<{
    rows: WoListDto[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!can(actor, "wo:read")) return fail("FORBIDDEN");
  const where = await buildWoWhere(actor, filters);
  const canReadCost = can(actor, "wo:cost-read");
  const [total, rows] = await Promise.all([
    prisma.workOrder.count({ where }),
    prisma.workOrder.findMany({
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
      rows: rows.map((row) => mapListRow(row, canReadCost)),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

export async function getWo(
  actor: AuthContext,
  id: number,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:read")) return fail("FORBIDDEN");
  const row = await prisma.workOrder.findFirst({
    where: { AND: [await woScope(actor), { id }] },
    select: detailSelect,
  });
  if (!row) return fail("NOT_FOUND", "Work Order tidak ditemukan");
  return { ok: true, data: mapDetailRow(row, can(actor, "wo:cost-read")) };
}

export type WoStats = {
  total: number;
  open: number;
  assigned: number;
  inProgress: number;
  waitingPart: number;
  pendingApproval: number;
  pendingVerification: number;
  verified: number;
  closed: number;
  overdue: number;
  cancelled: number;
};

/** Scoped KPI counts from real database aggregation. */
export async function getWoStats(
  actor: AuthContext,
): Promise<WoResult<WoStats>> {
  if (!can(actor, "wo:read")) return fail("FORBIDDEN");
  const scope = await woScope(actor);
  const now = new Date();
  const approverRole =
    actor.role === "CHIEF" || actor.role === "BUILDING_MANAGER"
      ? actor.role
      : null;
  const [groups, pendingApproval, overdue] = await Promise.all([
    prisma.workOrder.groupBy({
      by: ["status"],
      where: scope,
      _count: { _all: true },
    }),
    prisma.workOrder.count({
      where: {
        AND: [
          scope,
          approverRole
            ? {
                approvals: {
                  some: { status: "PENDING", requiredRole: approverRole },
                },
              }
            : { id: { in: [] } },
        ],
      },
    }),
    prisma.workOrder.count({
      where: {
        AND: [
          scope,
          { dueAt: { lt: now }, status: { in: [...OPEN_STATUSES] } },
        ],
      },
    }),
  ]);
  const count = (status: WoStatus) =>
    groups.find((group) => group.status === status)?._count._all ?? 0;
  const total = groups.reduce((sum, group) => sum + group._count._all, 0);
  return {
    ok: true,
    data: {
      total,
      open: count("OPEN"),
      assigned: count("ASSIGNED"),
      inProgress: count("IN_PROGRESS"),
      waitingPart: count("WAITING_PART"),
      pendingApproval,
      pendingVerification: count("DONE"),
      verified: count("VERIFIED"),
      closed: count("CLOSED"),
      overdue,
      cancelled: count("CANCELLED"),
    },
  };
}

export async function getAssigneeOptions(
  actor: AuthContext,
  woId: number,
): Promise<WoResult<{ id: number; name: string }[]>> {
  if (!can(actor, "wo:assign")) return fail("FORBIDDEN");
  const wo = await prisma.workOrder.findFirst({
    where: { AND: [await woScope(actor), { id: woId }] },
    select: { id: true, buildingId: true },
  });
  if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
  const rows = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { code: "TECHNICIAN" },
      buildings: { some: { buildingId: wo.buildingId } },
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return { ok: true, data: rows };
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createWo(
  actor: AuthContext,
  input: CreateWoInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:create")) return fail("FORBIDDEN");
  const selected = await validateSelectedAsset(
    actor,
    input.assetId,
    input.type,
  );
  if (!selected.ok) return selected.failure;
  const asset = selected.asset;

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (input.assigneeId !== undefined && input.assigneeId !== null) {
        const assignee = await validateAssigneeTx(
          tx,
          asset.buildingId,
          input.assigneeId,
        );
        if (!assignee) {
          return fail(
            "INVALID_ASSIGNEE",
            "Petugas tidak valid untuk gedung Work Order",
            {
              field: "assigneeId",
            },
          );
        }
      }
      const assigneeId = input.assigneeId ?? null;
      const estimatedCost = toDecimalOrNull(input.estimatedCost);
      const created = await tx.workOrder.create({
        data: {
          type: input.type,
          title: input.title,
          description: input.description ?? null,
          assetId: asset.id,
          buildingId: asset.buildingId,
          assigneeId,
          createdById: actor.userId,
          priority: input.priority,
          status: assigneeId ? "ASSIGNED" : "OPEN",
          isEmergency: input.isEmergency ?? false,
          requiresShutdown: input.requiresShutdown ?? false,
          estimatedCost,
          dueAt: parseOptionalDate(input.dueAt),
          ...(input.tasks && input.tasks.length > 0
            ? {
                tasks: {
                  create: input.tasks.map((task, index) => ({
                    seq: index + 1,
                    description: task.description,
                    isRequired: task.isRequired,
                  })),
                },
              }
            : {}),
        },
        select: { id: true },
      });
      await syncApprovals(tx, {
        id: created.id,
        requiresShutdown: input.requiresShutdown ?? false,
        estimatedCost,
        actualCost: null,
      });
      await logStatus(tx, created.id, null, "OPEN", actor.userId);
      if (assigneeId) {
        await logStatus(tx, created.id, "OPEN", "ASSIGNED", actor.userId);
      }
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "WO_CREATE",
          module: "work_order",
          entityType: "work_orders",
          entityId: created.id,
          newValues: {
            type: input.type,
            title: input.title,
            assetId: asset.id,
            buildingId: asset.buildingId,
            priority: input.priority,
            status: assigneeId ? "ASSIGNED" : "OPEN",
            assigneeId,
            estimatedCost: decimalStr(estimatedCost),
            requiresShutdown: input.requiresShutdown ?? false,
            isEmergency: input.isEmergency ?? false,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return {
        ok: true as const,
        data: await fetchDetail(tx, created.id, can(actor, "wo:cost-read")),
      };
    });
    return result;
  } catch (error) {
    if (error instanceof ApprovalConfigError) return configFailure();
    throw error;
  }
}

export async function createFromWr(
  actor: AuthContext,
  wrId: number,
  input: ConvertWoInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:create")) return fail("FORBIDDEN");
  const wrResult = await getWr(actor, wrId);
  if (!wrResult.ok) {
    if (wrResult.code === "NOT_FOUND")
      return fail("NOT_FOUND", "Work Request tidak ditemukan");
    return fail("FORBIDDEN");
  }
  const wr = wrResult.data;
  if (wr.status !== "APPROVED") {
    return fail("INVALID_TRANSITION", "Work Request harus berstatus APPROVED", {
      status: wr.status,
    });
  }
  const assetId = input.assetId ?? wr.assetId;
  if (assetId === null || assetId === undefined) {
    return fail("ASSET_REQUIRED", "Aset wajib dipilih untuk Work Order", {
      field: "assetId",
    });
  }
  const type: WoType = input.type ?? "CM";
  const selected = await validateSelectedAsset(actor, assetId, type);
  if (!selected.ok) return selected.failure;
  const asset = selected.asset;
  if (asset.buildingId !== wr.buildingId) {
    return fail(
      "ASSET_BUILDING_MISMATCH",
      "Aset harus berada di gedung Work Request",
      {
        field: "assetId",
      },
    );
  }
  const title =
    input.title ??
    (wr.description.slice(0, 80).trim() ||
      `Work Order WR-${String(wr.id).padStart(6, "0")}`);
  const description = input.description ?? wr.description;
  const priority: WoPriority = input.priority ?? wr.priority;

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (input.assigneeId !== undefined && input.assigneeId !== null) {
        const assignee = await validateAssigneeTx(
          tx,
          asset.buildingId,
          input.assigneeId,
        );
        if (!assignee) {
          return fail(
            "INVALID_ASSIGNEE",
            "Petugas tidak valid untuk gedung Work Order",
            {
              field: "assigneeId",
            },
          );
        }
      }
      const assigneeId = input.assigneeId ?? null;
      const estimatedCost = toDecimalOrNull(input.estimatedCost);
      let woId: number;
      try {
        const created = await tx.workOrder.create({
          data: {
            type,
            title,
            description,
            assetId: asset.id,
            buildingId: asset.buildingId,
            wrId,
            assigneeId,
            createdById: actor.userId,
            priority,
            status: assigneeId ? "ASSIGNED" : "OPEN",
            isEmergency: input.isEmergency ?? false,
            requiresShutdown: input.requiresShutdown ?? false,
            estimatedCost,
            dueAt: parseOptionalDate(input.dueAt),
            ...(input.tasks && input.tasks.length > 0
              ? {
                  tasks: {
                    create: input.tasks.map((task, index) => ({
                      seq: index + 1,
                      description: task.description,
                      isRequired: task.isRequired,
                    })),
                  },
                }
              : {}),
          },
          select: { id: true },
        });
        woId = created.id;
      } catch (error) {
        if (isPrismaError(error, "P2002")) {
          throw new TxAbort(
            fail(
              "WR_ALREADY_CONVERTED",
              "Work Request sudah dikonversi menjadi Work Order",
            ),
          );
        }
        throw error;
      }
      await syncApprovals(tx, {
        id: woId,
        requiresShutdown: input.requiresShutdown ?? false,
        estimatedCost,
        actualCost: null,
      });
      await logStatus(tx, woId, null, "OPEN", actor.userId);
      if (assigneeId) {
        await logStatus(tx, woId, "OPEN", "ASSIGNED", actor.userId);
      }
      const converted = await markConverted(tx, actor, wrId, woId, {
        ...meta,
        assetId: wr.assetId === null ? asset.id : undefined,
      });
      if (!converted.ok) {
        throw new TxAbort(
          fail("STALE", converted.message ?? "Work Request telah berubah"),
        );
      }
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "WO_CREATE",
          module: "work_order",
          entityType: "work_orders",
          entityId: woId,
          newValues: {
            type,
            title,
            assetId: asset.id,
            buildingId: asset.buildingId,
            wrId,
            priority,
            status: assigneeId ? "ASSIGNED" : "OPEN",
            assigneeId,
            estimatedCost: decimalStr(estimatedCost),
            requiresShutdown: input.requiresShutdown ?? false,
            isEmergency: input.isEmergency ?? false,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return {
        ok: true as const,
        data: await fetchDetail(tx, woId, can(actor, "wo:cost-read")),
      };
    });
    return result;
  } catch (error) {
    if (error instanceof TxAbort) return error.failure;
    if (error instanceof ApprovalConfigError) return configFailure();
    if (isPrismaError(error, "P2002")) {
      return fail(
        "WR_ALREADY_CONVERTED",
        "Work Request sudah dikonversi menjadi Work Order",
      );
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Update / correction
// ---------------------------------------------------------------------------

export async function updateWo(
  actor: AuthContext,
  id: number,
  input: UpdateWoInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:update")) return fail("FORBIDDEN");
  const scope = await woScope(actor);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.workOrder.findFirst({
        where: { AND: [scope, { id }] },
        select: {
          id: true,
          status: true,
          title: true,
          description: true,
          priority: true,
          dueAt: true,
          estimatedCost: true,
          actualCost: true,
          requiresShutdown: true,
          isEmergency: true,
          updatedAt: true,
        },
      });
      if (!existing) return fail("NOT_FOUND", "Work Order tidak ditemukan");
      if (!EDITABLE_PLANNER_STATUSES.includes(existing.status)) {
        return fail(
          "LOCKED",
          `Work Order berstatus ${STATUS_LABELS[existing.status]} terkunci`,
        );
      }
      const inputUpdatedAt = new Date(input.updatedAt);
      if (inputUpdatedAt.getTime() !== existing.updatedAt.getTime()) {
        return fail(
          "STALE",
          "Work Order telah diperbarui. Tinjau perubahan sebelum melanjutkan.",
        );
      }

      const data: Prisma.WorkOrderUncheckedUpdateManyInput = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const record = (field: string, oldValue: unknown, newValue: unknown) => {
        before[field] = oldValue;
        after[field] = newValue;
      };

      if (input.title !== undefined && input.title !== existing.title) {
        data.title = input.title;
        record("title", existing.title, input.title);
      }
      if (input.description !== undefined) {
        const next = input.description ?? null;
        if (next !== existing.description) {
          data.description = next;
          record("description", existing.description, next);
        }
      }
      if (
        input.priority !== undefined &&
        input.priority !== existing.priority
      ) {
        data.priority = input.priority;
        record("priority", existing.priority, input.priority);
      }
      if (input.dueAt !== undefined) {
        const next = parseOptionalDate(input.dueAt);
        const current = existing.dueAt;
        const same =
          next === null
            ? current === null
            : current !== null && next.getTime() === current.getTime();
        if (!same) {
          data.dueAt = next;
          record("dueAt", iso(current), iso(next));
        }
      }
      let approvalsAffected = false;
      let nextEstimatedCost = existing.estimatedCost;
      if (input.estimatedCost !== undefined) {
        const next = toDecimalOrNull(input.estimatedCost);
        if (!sameDecimal(existing.estimatedCost, next)) {
          data.estimatedCost = next;
          nextEstimatedCost = next;
          approvalsAffected = true;
          record(
            "estimatedCost",
            decimalStr(existing.estimatedCost),
            decimalStr(next),
          );
        }
      }
      let nextRequiresShutdown = existing.requiresShutdown;
      if (
        input.requiresShutdown !== undefined &&
        input.requiresShutdown !== existing.requiresShutdown
      ) {
        data.requiresShutdown = input.requiresShutdown;
        nextRequiresShutdown = input.requiresShutdown;
        approvalsAffected = true;
        record(
          "requiresShutdown",
          existing.requiresShutdown,
          input.requiresShutdown,
        );
      }
      if (
        input.isEmergency !== undefined &&
        input.isEmergency !== existing.isEmergency
      ) {
        data.isEmergency = input.isEmergency;
        record("isEmergency", existing.isEmergency, input.isEmergency);
      }

      if (Object.keys(after).length > 0) {
        const updateResult = await tx.workOrder.updateMany({
          where: {
            id: existing.id,
            status: existing.status,
            updatedAt: existing.updatedAt,
          },
          data,
        });
        if (updateResult.count === 0) {
          return fail(
            "STALE",
            "Work Order telah diperbarui. Tinjau perubahan sebelum melanjutkan.",
          );
        }
        if (approvalsAffected) {
          await resetRejectedApprovals(tx, existing.id);
          await syncApprovals(tx, {
            id: existing.id,
            estimatedCost: nextEstimatedCost,
            actualCost: existing.actualCost,
            requiresShutdown: nextRequiresShutdown,
          });
        }
        await recordAudit(
          {
            actorUserId: actor.userId,
            action: "WO_UPDATE",
            module: "work_order",
            entityType: "work_orders",
            entityId: existing.id,
            oldValues: before,
            newValues: after,
            ...metaFields(meta),
          },
          tx,
        );
      }
      return {
        ok: true as const,
        data: await fetchDetail(tx, existing.id, can(actor, "wo:cost-read")),
      };
    });
    return result;
  } catch (error) {
    if (error instanceof ApprovalConfigError) return configFailure();
    throw error;
  }
}

export async function correctWo(
  actor: AuthContext,
  id: number,
  input: CorrectWoInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:correct")) return fail("FORBIDDEN");
  if (input.correctionReason.trim().length < CORRECTION_REASON_MIN) {
    return fail("INVALID_INPUT", "Alasan koreksi minimal 5 karakter", {
      field: "correctionReason",
    });
  }
  const scope = await woScope(actor);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.workOrder.findFirst({
        where: { AND: [scope, { id }] },
        select: {
          id: true,
          status: true,
          title: true,
          description: true,
          priority: true,
          dueAt: true,
          estimatedCost: true,
          actualCost: true,
          requiresShutdown: true,
          isEmergency: true,
          completionNote: true,
          updatedAt: true,
        },
      });
      if (!existing) return fail("NOT_FOUND", "Work Order tidak ditemukan");
      if (existing.status === "CANCELLED") {
        return fail("LOCKED", "Work Order CANCELLED tidak dapat dikoreksi");
      }

      const data: Prisma.WorkOrderUncheckedUpdateManyInput = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const record = (field: string, oldValue: unknown, newValue: unknown) => {
        before[field] = oldValue;
        after[field] = newValue;
      };

      if (input.title !== undefined && input.title !== existing.title) {
        data.title = input.title;
        record("title", existing.title, input.title);
      }
      if (input.description !== undefined) {
        const next = input.description ?? null;
        if (next !== existing.description) {
          data.description = next;
          record("description", existing.description, next);
        }
      }
      if (
        input.priority !== undefined &&
        input.priority !== existing.priority
      ) {
        data.priority = input.priority;
        record("priority", existing.priority, input.priority);
      }
      if (input.dueAt !== undefined) {
        const next = parseOptionalDate(input.dueAt);
        const current = existing.dueAt;
        const same =
          next === null
            ? current === null
            : current !== null && next.getTime() === current.getTime();
        if (!same) {
          data.dueAt = next;
          record("dueAt", iso(current), iso(next));
        }
      }
      let approvalsAffected = false;
      let nextEstimatedCost = existing.estimatedCost;
      let nextActualCost = existing.actualCost;
      if (input.estimatedCost !== undefined) {
        const next = toDecimalOrNull(input.estimatedCost);
        if (!sameDecimal(existing.estimatedCost, next)) {
          data.estimatedCost = next;
          nextEstimatedCost = next;
          approvalsAffected = true;
          record(
            "estimatedCost",
            decimalStr(existing.estimatedCost),
            decimalStr(next),
          );
        }
      }
      if (input.actualCost !== undefined) {
        const next = toDecimalOrNull(input.actualCost);
        if (!sameDecimal(existing.actualCost, next)) {
          data.actualCost = next;
          nextActualCost = next;
          approvalsAffected = true;
          record(
            "actualCost",
            decimalStr(existing.actualCost),
            decimalStr(next),
          );
        }
      }
      let nextRequiresShutdown = existing.requiresShutdown;
      if (
        input.requiresShutdown !== undefined &&
        input.requiresShutdown !== existing.requiresShutdown
      ) {
        data.requiresShutdown = input.requiresShutdown;
        nextRequiresShutdown = input.requiresShutdown;
        approvalsAffected = true;
        record(
          "requiresShutdown",
          existing.requiresShutdown,
          input.requiresShutdown,
        );
      }
      if (
        input.isEmergency !== undefined &&
        input.isEmergency !== existing.isEmergency
      ) {
        data.isEmergency = input.isEmergency;
        record("isEmergency", existing.isEmergency, input.isEmergency);
      }
      if (input.completionNote !== undefined) {
        const next = input.completionNote ?? null;
        if (next !== existing.completionNote) {
          data.completionNote = next;
          record("completionNote", existing.completionNote, next);
        }
      }

      if (Object.keys(after).length > 0) {
        const updateResult = await tx.workOrder.updateMany({
          where: {
            id: existing.id,
            status: existing.status,
            updatedAt: existing.updatedAt,
          },
          data,
        });
        if (updateResult.count === 0) {
          return fail(
            "STALE",
            "Work Order telah diperbarui. Tinjau perubahan sebelum melanjutkan.",
          );
        }
        if (approvalsAffected) {
          await resetRejectedApprovals(tx, existing.id);
          await syncApprovals(tx, {
            id: existing.id,
            estimatedCost: nextEstimatedCost,
            actualCost: nextActualCost,
            requiresShutdown: nextRequiresShutdown,
          });
        }
      }
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "WO_CORRECT",
          module: "work_order",
          entityType: "work_orders",
          entityId: existing.id,
          oldValues: before,
          newValues: after,
          reason: input.correctionReason,
          ...metaFields(meta),
        },
        tx,
      );
      return {
        ok: true as const,
        data: await fetchDetail(tx, existing.id, can(actor, "wo:cost-read")),
      };
    });
    return result;
  } catch (error) {
    if (error instanceof ApprovalConfigError) return configFailure();
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Assign
// ---------------------------------------------------------------------------

export async function assignWo(
  actor: AuthContext,
  id: number,
  input: AssignWoInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:assign")) return fail("FORBIDDEN");
  const scope = await woScope(actor);
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.workOrder.findFirst({
      where: { AND: [scope, { id }] },
      select: { id: true, status: true, buildingId: true, assigneeId: true },
    });
    if (!existing) return fail("NOT_FOUND", "Work Order tidak ditemukan");
    if (!ASSIGNABLE_STATUSES.includes(existing.status)) {
      return fail(
        "LOCKED",
        `Work Order berstatus ${STATUS_LABELS[existing.status]} tidak dapat di-assign`,
      );
    }
    const assignee = await validateAssigneeTx(
      tx,
      existing.buildingId,
      input.assigneeId,
    );
    if (!assignee) {
      return fail(
        "INVALID_ASSIGNEE",
        "Petugas tidak valid untuk gedung Work Order",
        {
          field: "assigneeId",
        },
      );
    }
    const nextStatus: WoStatus =
      existing.status === "OPEN" ? "ASSIGNED" : existing.status;
    const updateResult = await tx.workOrder.updateMany({
      where: { id: existing.id, status: existing.status },
      data: { assigneeId: input.assigneeId, status: nextStatus },
    });
    if (updateResult.count === 0) {
      return fail(
        "STALE",
        "Work Order telah berubah. Muat ulang sebelum melanjutkan.",
      );
    }
    if (nextStatus !== existing.status) {
      await logStatus(
        tx,
        existing.id,
        existing.status,
        nextStatus,
        actor.userId,
      );
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_ASSIGN",
        module: "work_order",
        entityType: "work_orders",
        entityId: existing.id,
        oldValues: { assigneeId: existing.assigneeId },
        newValues: { assigneeId: input.assigneeId },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, existing.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

// ---------------------------------------------------------------------------
// Transition
// ---------------------------------------------------------------------------

export async function transitionWo(
  actor: AuthContext,
  id: number,
  input: TransitionInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  // Keep meta referenced for API symmetry; transitions use wo_status_logs only.
  void meta;
  const scope = await woScope(actor);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findFirst({
        where: { AND: [scope, { id }] },
        select: {
          id: true,
          type: true,
          status: true,
          buildingId: true,
          assetId: true,
          assigneeId: true,
          createdById: true,
          isEmergency: true,
          requiresShutdown: true,
          estimatedCost: true,
          actualCost: true,
          startedAt: true,
          doneAt: true,
          verifiedAt: true,
          verifiedById: true,
          closedAt: true,
          closedById: true,
          reworkCount: true,
          completionNote: true,
          pmScheduleId: true,
          tasks: {
            select: { id: true, seq: true, isRequired: true, isDone: true },
          },
          attachments: { select: { kind: true } },
          approvals: { select: { requiredRole: true, status: true } },
        },
      });
      if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");

      const rule = findTransition(wo.status, input.to);
      if (!rule) {
        if (wo.status === "CLOSED" || wo.status === "CANCELLED") {
          return fail(
            "LOCKED",
            `Work Order berstatus ${STATUS_LABELS[wo.status]} terkunci`,
          );
        }
        return fail(
          "INVALID_TRANSITION",
          `Transisi ${wo.status} ke ${input.to} tidak diizinkan`,
        );
      }

      let requiredPermission = rule.perm;
      const requiresApproval = rule.guards.includes("approval_always");
      if (requiresApproval) {
        const roles = requiredRoles(wo);
        requiredPermission = roles.length > 0 ? "wo:close-any" : "wo:close";
      }
      if (rule.actor === "assignee_or_planner") {
        const isAssignee = wo.assigneeId === actor.userId;
        const allowed =
          (isAssignee && can(actor, "wo:execute")) || can(actor, "wo:update");
        if (!allowed) {
          return fail(
            "FORBIDDEN",
            "Hanya petugas atau perencana yang dapat melakukan aksi ini",
          );
        }
      } else {
        if (!can(actor, requiredPermission)) return fail("FORBIDDEN");
        if (rule.actor === "assignee") {
          if (wo.assigneeId !== actor.userId) {
            return fail(
              "FORBIDDEN",
              "Hanya petugas yang ditugaskan yang dapat melakukan aksi ini",
            );
          }
        } else if (rule.actor === "verifier") {
          if (wo.assigneeId === actor.userId) {
            return fail(
              "FORBIDDEN",
              "Petugas tidak dapat memverifikasi pekerjaannya sendiri",
            );
          }
        }
      }

      const reason = input.reason?.trim() || null;
      const completionNote = input.completionNote?.trim() || null;
      const missing: string[] = [];

      if (rule.guards.includes("reason")) {
        if (!reason || reason.length < REASON_MIN) {
          missing.push("reason");
        }
      }

      if (rule.guards.includes("completion")) {
        for (const task of wo.tasks) {
          if (task.isRequired && !task.isDone) {
            missing.push(`task:${task.seq}`);
          }
        }
        const requiredPhotos = PHOTO_RULES[wo.type as WoType];
        const kinds = new Set(
          wo.attachments.map((att) => att.kind as WoPhotoKind),
        );
        for (const kind of requiredPhotos) {
          if (!kinds.has(kind)) missing.push(`photo:${kind}`);
        }
        if (wo.type === "CM") {
          if (!completionNote || completionNote.length < COMPLETION_NOTE_MIN) {
            missing.push("completionNote");
          }
        }
      }

      if (missing.length > 0) {
        return fail(
          "REQUIREMENTS_INCOMPLETE",
          "Syarat transisi belum terpenuhi",
          { missing },
        );
      }

      if (
        rule.guards.includes("approval_unless_emergency") &&
        !wo.isEmergency
      ) {
        const roles = requiredRoles(wo);
        const missingRoles = approvalMissingFor(wo, wo.approvals);
        if (missingRoles.length > 0) {
          return fail("APPROVAL_REQUIRED", "Persetujuan belum lengkap", {
            missing: missingRoles,
            required: roles,
          });
        }
      }
      if (requiresApproval) {
        const missingRoles = approvalMissingFor(wo, wo.approvals);
        if (missingRoles.length > 0) {
          return fail("APPROVAL_REQUIRED", "Persetujuan belum lengkap", {
            missing: missingRoles,
          });
        }
      }

      const now = new Date();
      const data: Prisma.WorkOrderUncheckedUpdateManyInput = {
        status: rule.to,
      };
      if (rule.to === "IN_PROGRESS") {
        if (wo.startedAt === null) data.startedAt = now;
        if (wo.status === "WAITING_PART") data.waitingReason = null;
      }
      if (rule.to === "WAITING_PART") {
        data.waitingReason = reason;
      }
      if (rule.to === "DONE") {
        data.doneAt = now;
        if (completionNote !== null) data.completionNote = completionNote;
      }
      if (rule.to === "VERIFIED") {
        data.verifiedAt = now;
        data.verifiedById = actor.userId;
      }
      if (wo.status === "DONE" && rule.to === "IN_PROGRESS") {
        data.reworkCount = wo.reworkCount + 1;
        data.doneAt = null;
        data.verifiedAt = null;
        data.verifiedById = null;
      }
      if (rule.to === "CLOSED") {
        data.closedAt = now;
        data.closedById = actor.userId;
      }
      if (rule.to === "CANCELLED") {
        data.cancelledAt = now;
        data.cancelReason = reason;
      }

      const updateResult = await tx.workOrder.updateMany({
        where: { id: wo.id, status: wo.status },
        data,
      });
      if (updateResult.count === 0) {
        return fail(
          "STALE",
          "Work Order telah berubah. Muat ulang sebelum melanjutkan.",
        );
      }
      await logStatus(tx, wo.id, wo.status, rule.to, actor.userId, reason);
      if (
        wo.pmScheduleId !== null &&
        (rule.to === "DONE" ||
          (wo.status === "DONE" && rule.to === "IN_PROGRESS"))
      ) {
        const latest = await tx.workOrder.aggregate({
          where: { pmScheduleId: wo.pmScheduleId, doneAt: { not: null } },
          _max: { doneAt: true },
        });
        await tx.pmSchedule.updateMany({
          where: { id: wo.pmScheduleId },
          data: { lastCompletedAt: latest._max.doneAt },
        });
      }
      return {
        ok: true as const,
        data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
      };
    });
    return result;
  } catch (error) {
    if (error instanceof ApprovalConfigError) return configFailure();
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Approval decisions
// ---------------------------------------------------------------------------

export async function decideApproval(
  actor: AuthContext,
  id: number,
  role: string,
  input: ApprovalDecisionInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:approve")) return fail("FORBIDDEN");
  if (role !== "BUILDING_MANAGER" && role !== "CHIEF") {
    return fail("INVALID_INPUT", "Role persetujuan tidak valid");
  }
  if (actor.role !== role) {
    return fail(
      "WRONG_APPROVER_ROLE",
      "Role Anda tidak berwenang untuk tahap persetujuan ini",
    );
  }
  const scope = await woScope(actor);
  const result = await prisma.$transaction(async (tx) => {
    const wo = await tx.workOrder.findFirst({
      where: { AND: [scope, { id }] },
      select: { id: true, createdById: true, status: true, buildingId: true },
    });
    if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
    if (wo.createdById === actor.userId) {
      return fail(
        "SELF_APPROVAL",
        "Pembuat Work Order tidak dapat menyetujui Work Order sendiri",
      );
    }
    const approval = await tx.woApproval.findFirst({
      where: { woId: wo.id, requiredRole: role },
      select: { id: true, status: true },
    });
    if (!approval) return fail("NOT_FOUND", "Persetujuan tidak ditemukan");
    if (approval.status !== "PENDING") {
      return fail("APPROVAL_NOT_PENDING", "Persetujuan sudah diputuskan");
    }
    const updateResult = await tx.woApproval.updateMany({
      where: { id: approval.id, status: "PENDING" },
      data: {
        status: input.decision,
        decidedById: actor.userId,
        decidedAt: new Date(),
        note: input.note ?? null,
      },
    });
    if (updateResult.count === 0) {
      return fail(
        "STALE",
        "Persetujuan telah berubah. Muat ulang sebelum melanjutkan.",
      );
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_APPROVAL",
        module: "work_order",
        entityType: "work_orders",
        entityId: wo.id,
        oldValues: { requiredRole: role, status: "PENDING" },
        newValues: {
          requiredRole: role,
          status: input.decision,
          note: input.note ?? null,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export async function addTask(
  actor: AuthContext,
  woId: number,
  input: TaskCreateInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:update")) return fail("FORBIDDEN");
  const scope = await woScope(actor);
  const result = await prisma.$transaction(async (tx) => {
    const wo = await tx.workOrder.findFirst({
      where: { AND: [scope, { id: woId }] },
      select: { id: true, status: true },
    });
    if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
    if (!EDITABLE_PLANNER_STATUSES.includes(wo.status)) {
      return fail(
        "LOCKED",
        `Work Order berstatus ${STATUS_LABELS[wo.status]} terkunci`,
      );
    }
    const aggregate = await tx.woTask.aggregate({
      where: { woId: wo.id },
      _max: { seq: true },
    });
    const seq = (aggregate._max.seq ?? 0) + 1;
    const task = await tx.woTask.create({
      data: {
        woId: wo.id,
        seq,
        description: input.description,
        isRequired: input.isRequired ?? true,
      },
      select: { id: true },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_TASK_ADD",
        module: "work_order",
        entityType: "work_orders",
        entityId: wo.id,
        newValues: { taskId: task.id, seq, description: input.description },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

export async function updateTask(
  actor: AuthContext,
  woId: number,
  taskId: number,
  input: TaskUpdateInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  const executionFields =
    input.isDone !== undefined || input.note !== undefined;
  const plannerFields =
    input.description !== undefined || input.isRequired !== undefined;
  if (!executionFields && !plannerFields) {
    return fail("INVALID_INPUT", "Minimal satu field harus diisi");
  }
  if (executionFields && !can(actor, "wo:execute")) return fail("FORBIDDEN");
  if (plannerFields && !can(actor, "wo:update")) return fail("FORBIDDEN");
  const scope = await woScope(actor);
  const result = await prisma.$transaction(async (tx) => {
    const wo = await tx.workOrder.findFirst({
      where: { AND: [scope, { id: woId }] },
      select: { id: true, status: true, assigneeId: true },
    });
    if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
    const task = await tx.woTask.findFirst({
      where: { id: taskId, woId: wo.id },
      select: {
        id: true,
        description: true,
        isRequired: true,
        isDone: true,
        note: true,
      },
    });
    if (!task) return fail("NOT_FOUND", "Tugas tidak ditemukan");

    if (executionFields) {
      if (wo.assigneeId !== actor.userId) {
        return fail(
          "FORBIDDEN",
          "Hanya petugas yang ditugaskan yang dapat memperbarui eksekusi",
        );
      }
      if (!EXECUTION_STATUSES.includes(wo.status)) {
        return fail(
          "LOCKED",
          `Work Order berstatus ${STATUS_LABELS[wo.status]} tidak dapat dieksekusi`,
        );
      }
    }
    if (plannerFields) {
      if (!EDITABLE_PLANNER_STATUSES.includes(wo.status)) {
        return fail(
          "LOCKED",
          `Work Order berstatus ${STATUS_LABELS[wo.status]} terkunci`,
        );
      }
    }

    const data: Prisma.WoTaskUncheckedUpdateInput = {};
    if (input.description !== undefined) data.description = input.description;
    if (input.isRequired !== undefined) data.isRequired = input.isRequired;
    if (input.isDone !== undefined) {
      data.isDone = input.isDone;
      data.doneAt = input.isDone ? new Date() : null;
      data.doneById = input.isDone ? actor.userId : null;
    }
    if (input.note !== undefined) data.note = input.note ?? null;

    await tx.woTask.update({ where: { id: task.id }, data });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_TASK_UPDATE",
        module: "work_order",
        entityType: "work_orders",
        entityId: wo.id,
        oldValues: {
          taskId: task.id,
          description: task.description,
          isRequired: task.isRequired,
          isDone: task.isDone,
          note: task.note,
        },
        newValues: {
          taskId: task.id,
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.isRequired !== undefined
            ? { isRequired: input.isRequired }
            : {}),
          ...(input.isDone !== undefined ? { isDone: input.isDone } : {}),
          ...(input.note !== undefined ? { note: input.note ?? null } : {}),
        },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

export async function deleteTask(
  actor: AuthContext,
  woId: number,
  taskId: number,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:update")) return fail("FORBIDDEN");
  const scope = await woScope(actor);
  const result = await prisma.$transaction(async (tx) => {
    const wo = await tx.workOrder.findFirst({
      where: { AND: [scope, { id: woId }] },
      select: { id: true, status: true },
    });
    if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
    if (!EDITABLE_PLANNER_STATUSES.includes(wo.status)) {
      return fail(
        "LOCKED",
        `Work Order berstatus ${STATUS_LABELS[wo.status]} terkunci`,
      );
    }
    const task = await tx.woTask.findFirst({
      where: { id: taskId, woId: wo.id },
      select: { id: true, seq: true, description: true },
    });
    if (!task) return fail("NOT_FOUND", "Tugas tidak ditemukan");
    await tx.woTask.delete({ where: { id: task.id } });

    const remaining = await tx.woTask.findMany({
      where: { woId: wo.id },
      select: { id: true },
      orderBy: { seq: "asc" },
    });
    if (remaining.length > 0) {
      // Move to temporary values first to avoid unique (wo_id, seq) collisions.
      for (let i = 0; i < remaining.length; i += 1) {
        await tx.woTask.update({
          where: { id: remaining[i].id },
          data: { seq: 10_000 + i },
        });
      }
      for (let i = 0; i < remaining.length; i += 1) {
        await tx.woTask.update({
          where: { id: remaining[i].id },
          data: { seq: i + 1 },
        });
      }
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_TASK_DELETE",
        module: "work_order",
        entityType: "work_orders",
        entityId: wo.id,
        oldValues: {
          taskId: task.id,
          seq: task.seq,
          description: task.description,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

export type WoAttachmentFile = {
  buffer: Buffer;
  originalName: string;
  declaredType?: string | null;
  kind: WoPhotoKind;
};

function canUploadInWindow(
  actor: AuthContext,
  wo: { status: WoStatus; assigneeId: number | null },
  kind: WoPhotoKind,
): boolean {
  const canExecute = can(actor, "wo:execute");
  const canUpdate = can(actor, "wo:update");
  const isAssignee = wo.assigneeId === actor.userId;
  if (canExecute && isAssignee) {
    if (EXECUTION_STATUSES.includes(wo.status)) return true;
    if (kind === "BEFORE" && wo.status === "ASSIGNED") return true;
  }
  if (
    canUpdate &&
    kind === "OTHER" &&
    wo.status !== "CLOSED" &&
    wo.status !== "CANCELLED"
  ) {
    return true;
  }
  return false;
}

export async function addAttachment(
  actor: AuthContext,
  woId: number,
  file: WoAttachmentFile,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:execute") && !can(actor, "wo:update"))
    return fail("FORBIDDEN");
  const scope = await woScope(actor);
  const existing = await prisma.workOrder.findFirst({
    where: { AND: [scope, { id: woId }] },
    select: { id: true, status: true, assigneeId: true },
  });
  if (!existing) return fail("NOT_FOUND", "Work Order tidak ditemukan");
  if (!canUploadInWindow(actor, existing, file.kind)) {
    if (existing.status === "CLOSED" || existing.status === "CANCELLED") {
      return fail(
        "LOCKED",
        `Work Order berstatus ${STATUS_LABELS[existing.status]} terkunci`,
      );
    }
    return fail(
      "INVALID_TRANSITION",
      "Status Work Order tidak mengizinkan unggahan lampiran ini",
    );
  }
  if (!validateAttachmentSize(file.buffer.length)) {
    return fail("FILE_TOO_LARGE", "Ukuran file maksimum 5 MB");
  }
  const mimeType = sniffImageMime(file.buffer);
  if (!mimeType) {
    return fail(
      "UNSUPPORTED_FILE_TYPE",
      "File harus berupa JPEG, PNG, atau WEBP",
    );
  }
  const originalName = sanitizeOriginalName(file.originalName);
  const storageKey = randomUUID();

  await writeAttachmentFile(storageKey, file.buffer);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const fresh = await tx.workOrder.findFirst({
        where: { AND: [scope, { id: woId }] },
        select: { id: true, status: true, assigneeId: true },
      });
      if (!fresh) return fail("NOT_FOUND", "Work Order tidak ditemukan");
      if (!canUploadInWindow(actor, fresh, file.kind)) {
        if (fresh.status === "CLOSED" || fresh.status === "CANCELLED") {
          return fail(
            "LOCKED",
            `Work Order berstatus ${STATUS_LABELS[fresh.status]} terkunci`,
          );
        }
        return fail(
          "INVALID_TRANSITION",
          "Status Work Order tidak mengizinkan unggahan lampiran ini",
        );
      }
      const [total, byKind] = await Promise.all([
        tx.woAttachment.count({ where: { woId: fresh.id } }),
        tx.woAttachment.count({ where: { woId: fresh.id, kind: file.kind } }),
      ]);
      if (
        total >= MAX_ATTACHMENTS_PER_WO ||
        byKind >= MAX_ATTACHMENTS_BY_KIND[file.kind]
      ) {
        return fail(
          "ATTACHMENT_LIMIT",
          "Batas jumlah lampiran Work Order tercapai",
        );
      }
      const attachment = await tx.woAttachment.create({
        data: {
          woId: fresh.id,
          kind: file.kind,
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
          action: "WO_ATTACHMENT_ADD",
          module: "work_order",
          entityType: "work_orders",
          entityId: fresh.id,
          newValues: {
            attachmentId: attachment.id,
            kind: file.kind,
            originalName,
            mimeType,
            sizeBytes: file.buffer.length,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return {
        ok: true as const,
        data: await fetchDetail(tx, fresh.id, can(actor, "wo:cost-read")),
      };
    });
    if (!result.ok)
      await deleteAttachmentFile(storageKey).catch(() => undefined);
    return result;
  } catch (error) {
    await deleteAttachmentFile(storageKey).catch(() => undefined);
    throw error;
  }
}

export async function removeAttachment(
  actor: AuthContext,
  woId: number,
  attachmentId: number,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  if (!can(actor, "wo:execute") && !can(actor, "wo:update"))
    return fail("FORBIDDEN");
  const scope = await woScope(actor);
  type RemoveResult =
    | { ok: true; data: WoDetailDto; storageKey: string }
    | WoFailure;
  const result: RemoveResult = await prisma.$transaction(async (tx) => {
    const wo = await tx.workOrder.findFirst({
      where: { AND: [scope, { id: woId }] },
      select: { id: true, status: true, assigneeId: true },
    });
    if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
    const attachment = await tx.woAttachment.findFirst({
      where: { id: attachmentId, woId: wo.id },
      select: {
        id: true,
        kind: true,
        storageKey: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        uploadedById: true,
      },
    });
    if (!attachment) return fail("NOT_FOUND", "Lampiran tidak ditemukan");
    if (attachment.uploadedById !== actor.userId) {
      return fail(
        "FORBIDDEN",
        "Hanya pengunggah yang dapat menghapus lampiran ini",
      );
    }
    if (!canUploadInWindow(actor, wo, attachment.kind as WoPhotoKind)) {
      if (wo.status === "CLOSED" || wo.status === "CANCELLED") {
        return fail(
          "LOCKED",
          `Work Order berstatus ${STATUS_LABELS[wo.status]} terkunci`,
        );
      }
      return fail(
        "INVALID_TRANSITION",
        "Status Work Order tidak mengizinkan hapus lampiran ini",
      );
    }
    const deleted = await tx.woAttachment.deleteMany({
      where: { id: attachment.id, woId: wo.id },
    });
    if (deleted.count === 0)
      return fail("NOT_FOUND", "Lampiran tidak ditemukan");
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_ATTACHMENT_DELETE",
        module: "work_order",
        entityType: "work_orders",
        entityId: wo.id,
        oldValues: {
          attachmentId: attachment.id,
          kind: attachment.kind,
          originalName: attachment.originalName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
      storageKey: attachment.storageKey,
    };
  });
  if (!result.ok) return result;
  await deleteAttachmentFile(result.storageKey).catch(() => undefined);
  return { ok: true, data: result.data };
}

export async function getAttachment(
  actor: AuthContext,
  woId: number,
  attachmentId: number,
): Promise<
  WoResult<{
    buffer: Buffer;
    mimeType: string;
    originalName: string;
  }>
> {
  if (!can(actor, "wo:read")) return fail("FORBIDDEN");
  const wo = await prisma.workOrder.findFirst({
    where: { AND: [await woScope(actor), { id: woId }] },
    select: { id: true },
  });
  if (!wo) return fail("NOT_FOUND", "Work Order tidak ditemukan");
  const attachment = await prisma.woAttachment.findFirst({
    where: { id: attachmentId, woId: wo.id },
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

// ---------------------------------------------------------------------------
// PM integration: create a WO inside the caller's PM transaction
// ---------------------------------------------------------------------------

export type PmWoInput = {
  assetId: number;
  buildingId: number;
  title: string;
  description?: string | null;
  priority: WoPriority;
  requiresShutdown: boolean;
  dueAt: Date;
  estimatedCost?: string | null;
  assigneeId?: number | null;
  pmScheduleId: number;
  pmDueDate: Date;
  pmTemplateVersion: string;
  tasks: { description: string; isRequired: boolean }[];
};

/**
 * Creates a PM-origin Work Order inside a caller-owned transaction. Reuses the
 * same WO persistence, approval sync, status log and audit behavior as createWo;
 * the PM permission gate is enforced by the PM service before calling this.
 * Unique (pm_schedule_id, pm_due_date) makes generation idempotent per window.
 */
export async function createWoFromPmTx(
  tx: Prisma.TransactionClient,
  actor: AuthContext,
  input: PmWoInput,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<{ id: number }>> {
  const asset = await tx.asset.findFirst({
    where: { id: input.assetId, buildingId: input.buildingId },
    select: { id: true, buildingId: true, status: true },
  });
  if (!asset) return fail("NOT_FOUND", "Aset tidak ditemukan");
  if (asset.status !== "ACTIVE") {
    return fail("ASSET_NOT_SELECTABLE", "Aset harus berstatus ACTIVE untuk PM");
  }
  const assigneeId = input.assigneeId ?? null;
  if (assigneeId !== null) {
    const assignee = await validateAssigneeTx(tx, asset.buildingId, assigneeId);
    if (!assignee)
      return fail("INVALID_ASSIGNEE", "Petugas tidak valid untuk gedung PM");
  }
  const estimatedCost = toDecimalOrNull(input.estimatedCost ?? null);
  let created: { id: number };
  try {
    created = await tx.workOrder.create({
      data: {
        type: "PM",
        title: input.title,
        description: input.description ?? null,
        assetId: asset.id,
        buildingId: asset.buildingId,
        pmScheduleId: input.pmScheduleId,
        pmDueDate: input.pmDueDate,
        pmTemplateVersion: input.pmTemplateVersion,
        assigneeId,
        createdById: actor.userId,
        priority: input.priority,
        status: assigneeId ? "ASSIGNED" : "OPEN",
        requiresShutdown: input.requiresShutdown,
        estimatedCost,
        dueAt: input.dueAt,
        ...(input.tasks.length > 0
          ? {
              tasks: {
                create: input.tasks.map((task, index) => ({
                  seq: index + 1,
                  description: task.description,
                  isRequired: task.isRequired,
                })),
              },
            }
          : {}),
      },
      select: { id: true },
    });
  } catch (error) {
    if (isPrismaError(error, "P2002")) {
      return fail(
        "DUPLICATE_PM_WINDOW",
        "Work Order untuk jadwal dan tanggal ini sudah ada",
      );
    }
    throw error;
  }
  await syncApprovals(tx, {
    id: created.id,
    requiresShutdown: input.requiresShutdown,
    estimatedCost,
    actualCost: null,
  });
  await logStatus(
    tx,
    created.id,
    null,
    "OPEN",
    actor.userId,
    `PM-${String(input.pmScheduleId).padStart(6, "0")}`,
  );
  if (assigneeId) {
    await logStatus(tx, created.id, "OPEN", "ASSIGNED", actor.userId);
  }
  await recordAudit(
    {
      actorUserId: actor.userId,
      action: "WO_CREATE",
      module: "work_order",
      entityType: "work_orders",
      entityId: created.id,
      newValues: {
        type: "PM",
        title: input.title,
        assetId: asset.id,
        buildingId: asset.buildingId,
        priority: input.priority,
        status: assigneeId ? "ASSIGNED" : "OPEN",
        assigneeId,
        estimatedCost: decimalStr(estimatedCost),
        requiresShutdown: input.requiresShutdown,
        pmScheduleId: input.pmScheduleId,
        pmDueDate: input.pmDueDate.toISOString(),
        pmTemplateVersion: input.pmTemplateVersion,
      },
      ...metaFields(meta),
    },
    tx,
  );
  return { ok: true, data: { id: created.id } };
}

// ---------------------------------------------------------------------------
// Parts used (atomic stock consumption via Inventory service)
// ---------------------------------------------------------------------------

async function loadWoForPartsTx(
  tx: Prisma.TransactionClient,
  actor: AuthContext,
  woId: number,
) {
  const scope = await woScope(actor);
  const wo = await tx.workOrder.findFirst({
    where: { AND: [scope, { id: woId }] },
    select: {
      id: true,
      status: true,
      buildingId: true,
      assigneeId: true,
      createdById: true,
    },
  });
  if (!wo)
    return {
      ok: false as const,
      failure: fail("NOT_FOUND", "Work Order tidak ditemukan"),
    };
  if (TERMINAL_STATUSES.includes(wo.status)) {
    return {
      ok: false as const,
      failure: fail(
        "LOCKED",
        `Work Order berstatus ${STATUS_LABELS[wo.status]} terkunci`,
      ),
    };
  }
  const isAssignee = wo.assigneeId === actor.userId;
  const allowed =
    (isAssignee && can(actor, "wo:execute")) || can(actor, "wo:update");
  if (!allowed) {
    return {
      ok: false as const,
      failure: fail(
        "FORBIDDEN",
        "Hanya petugas atau perencana yang dapat mencatat pemakaian part",
      ),
    };
  }
  if (!EDITABLE_PLANNER_STATUSES.includes(wo.status)) {
    return {
      ok: false as const,
      failure: fail(
        "LOCKED",
        `Work Order berstatus ${STATUS_LABELS[wo.status]} tidak dapat diubah partnya`,
      ),
    };
  }
  return { ok: true as const, wo };
}

function mapPartResultFailure(
  code: string,
  message?: string,
  details?: Record<string, unknown>,
): WoFailure {
  if (code === "INSUFFICIENT_STOCK") {
    return fail(
      "INSUFFICIENT_STOCK",
      message ?? "Stok tidak mencukupi",
      details,
    );
  }
  if (code === "PART_INACTIVE")
    return fail("PART_INACTIVE", message ?? "Part tidak aktif", details);
  if (code === "NOT_FOUND")
    return fail("NOT_FOUND", message ?? "Part tidak ditemukan", details);
  return fail("INVALID_INPUT", message ?? "Input part tidak valid", details);
}

async function fetchPartOrFailTx(
  tx: Prisma.TransactionClient,
  partId: number,
): Promise<
  | {
      ok: true;
      part: {
        id: number;
        code: string;
        name: string;
        unit: string;
        isActive: boolean;
      };
    }
  | { ok: false; failure: WoFailure }
> {
  const part = await tx.sparePart.findUnique({
    where: { id: partId },
    select: { id: true, code: true, name: true, unit: true, isActive: true },
  });
  if (!part)
    return { ok: false, failure: fail("NOT_FOUND", "Part tidak ditemukan") };
  if (!part.isActive)
    return { ok: false, failure: fail("PART_INACTIVE", "Part tidak aktif") };
  return { ok: true, part };
}

export async function addWoPart(
  actor: AuthContext,
  woId: number,
  input: { partId: number; qty: number },
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const loaded = await loadWoForPartsTx(tx, actor, woId);
      if (!loaded.ok) return loaded.failure;
      const wo = loaded.wo;
      const partCheck = await fetchPartOrFailTx(tx, input.partId);
      if (!partCheck.ok) return partCheck.failure;
      const existing = await tx.woPartUsed.findUnique({
        where: {
          workOrderId_partId: { workOrderId: wo.id, partId: input.partId },
        },
        select: { id: true },
      });
      if (existing) {
        return fail(
          "INVALID_STATE",
          "Part sudah tercatat pada Work Order ini",
          {
            partId: input.partId,
          },
        );
      }
      const consumed = await consumeStockTx(tx, {
        partId: input.partId,
        buildingId: wo.buildingId,
        qty: input.qty,
        userId: actor.userId,
        refType: "WORK_ORDER",
        refId: String(wo.id),
        referenceNumber: woNumber(wo.id),
        reason: `Pemakaian part pada ${woNumber(wo.id)}`,
      });
      if (!consumed.ok)
        return mapPartResultFailure(
          consumed.code,
          consumed.message,
          consumed.details,
        );
      await tx.woPartUsed.create({
        data: {
          workOrderId: wo.id,
          partId: input.partId,
          buildingId: wo.buildingId,
          qty: input.qty,
          createdById: actor.userId,
        },
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "WO_PART_ADD",
          module: "work_order",
          entityType: "wo_parts_used",
          entityId: wo.id,
          newValues: {
            partId: input.partId,
            partCode: partCheck.part.code,
            qty: input.qty,
            buildingId: wo.buildingId,
            movementId: consumed.data.movementId,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return {
        ok: true as const,
        data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
      };
    });
    return result;
  } catch (error) {
    if (error instanceof TxAbort) return error.failure;
    if (isPrismaError(error, "P2002")) {
      return fail("INVALID_STATE", "Part sudah tercatat pada Work Order ini");
    }
    throw error;
  }
}

export async function updateWoPart(
  actor: AuthContext,
  woId: number,
  partId: number,
  input: { qty: number },
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  const result = await prisma.$transaction(async (tx) => {
    const loaded = await loadWoForPartsTx(tx, actor, woId);
    if (!loaded.ok) return loaded.failure;
    const wo = loaded.wo;
    const row = await tx.woPartUsed.findUnique({
      where: { workOrderId_partId: { workOrderId: wo.id, partId } },
      select: { id: true, qty: true },
    });
    if (!row) return fail("NOT_FOUND", "Pemakaian part tidak ditemukan");
    const delta = input.qty - row.qty;
    if (delta === 0) {
      return {
        ok: true as const,
        data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
      };
    }
    if (delta > 0) {
      const partCheck = await fetchPartOrFailTx(tx, partId);
      if (!partCheck.ok) return partCheck.failure;
      const consumed = await consumeStockTx(tx, {
        partId,
        buildingId: wo.buildingId,
        qty: delta,
        userId: actor.userId,
        refType: "WORK_ORDER",
        refId: String(wo.id),
        referenceNumber: woNumber(wo.id),
        reason: `Penambahan pemakaian part pada ${woNumber(wo.id)}`,
      });
      if (!consumed.ok)
        return mapPartResultFailure(
          consumed.code,
          consumed.message,
          consumed.details,
        );
    } else {
      const returned = await returnStockTx(tx, {
        partId,
        buildingId: wo.buildingId,
        qty: -delta,
        userId: actor.userId,
        refType: "WO_RETURN",
        refId: String(wo.id),
        referenceNumber: woNumber(wo.id),
        reason: `Pengurangan pemakaian part pada ${woNumber(wo.id)}`,
      });
      if (!returned.ok)
        return mapPartResultFailure(
          returned.code,
          returned.message,
          returned.details,
        );
    }
    await tx.woPartUsed.update({
      where: { id: row.id },
      data: { qty: input.qty },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_PART_UPDATE",
        module: "work_order",
        entityType: "wo_parts_used",
        entityId: wo.id,
        oldValues: { partId, qty: row.qty },
        newValues: { partId, qty: input.qty, buildingId: wo.buildingId },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

export async function removeWoPart(
  actor: AuthContext,
  woId: number,
  partId: number,
  meta?: Partial<AuditMeta>,
): Promise<WoResult<WoDetailDto>> {
  const result = await prisma.$transaction(async (tx) => {
    const loaded = await loadWoForPartsTx(tx, actor, woId);
    if (!loaded.ok) return loaded.failure;
    const wo = loaded.wo;
    const row = await tx.woPartUsed.findUnique({
      where: { workOrderId_partId: { workOrderId: wo.id, partId } },
      select: { id: true, qty: true },
    });
    if (!row) return fail("NOT_FOUND", "Pemakaian part tidak ditemukan");
    const returned = await returnStockTx(tx, {
      partId,
      buildingId: wo.buildingId,
      qty: row.qty,
      userId: actor.userId,
      refType: "WO_RETURN",
      refId: String(wo.id),
      referenceNumber: woNumber(wo.id),
      reason: `Pembatalan pemakaian part pada ${woNumber(wo.id)}`,
    });
    if (!returned.ok)
      return mapPartResultFailure(
        returned.code,
        returned.message,
        returned.details,
      );
    await tx.woPartUsed.delete({ where: { id: row.id } });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "WO_PART_REMOVE",
        module: "work_order",
        entityType: "wo_parts_used",
        entityId: wo.id,
        oldValues: { partId, qty: row.qty },
        newValues: { removed: true, buildingId: wo.buildingId },
        ...metaFields(meta),
      },
      tx,
    );
    return {
      ok: true as const,
      data: await fetchDetail(tx, wo.id, can(actor, "wo:cost-read")),
    };
  });
  return result;
}

// ---------------------------------------------------------------------------
// Contracts for future modules (not implemented here)
// ---------------------------------------------------------------------------
// createFromPm(auth, scheduleId, ...) — PM module will create WO rows with
// pmScheduleId via this service inside its own transaction.
// consumeParts(tx, auth, woId, items) — Inventory module will create
// wo_parts_used and decrement stock inside the same transaction.
