import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import { assetScope } from "@/lib/assets/scope";
import { recordAudit } from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import type { AuthContext } from "@/lib/types/auth";
import { ApprovalConfigError } from "@/lib/work-orders/approval";
import { createWoFromPmTx } from "@/lib/work-orders/service";
import { pmScope } from "@/lib/pm/scope";
import {
  addFrequency,
  normalizeFrequencyValue,
  parsePmDate,
  scheduleNumber,
  type PmFrequencyType,
  type PmMaintenanceType,
  type PmPriority,
  type PmScheduleStatus,
} from "@/lib/pm/rules";
import type {
  CreateScheduleInput,
  CreateTemplateInput,
  PmHistoryListFilters,
  PmScheduleListFilters,
  PmTemplateListFilters,
  UpdateScheduleInput,
  UpdateTemplateInput,
} from "@/lib/pm/schemas";

export type PmErrorCode =
  | "FORBIDDEN"
  | "SELF_APPROVAL"
  | "WRONG_APPROVER_ROLE"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "DUPLICATE_CODE"
  | "ASSET_NOT_SCHEDULABLE"
  | "INVALID_ASSIGNEE"
  | "TEMPLATE_NOT_PUBLISHED"
  | "TEMPLATE_EQUIPMENT_MISMATCH"
  | "TEMPLATE_LOCKED"
  | "INVALID_STATE"
  | "STALE"
  | "APPROVAL_NOT_PENDING"
  | "NOT_DUE"
  | "DUPLICATE_PM_WINDOW"
  | "CONFIG_ERROR";

export type PmFailure = {
  ok: false;
  code: PmErrorCode;
  message?: string;
  details?: Record<string, unknown>;
};

export type PmResult<T> = { ok: true; data: T } | PmFailure;

const ERROR_STATUS: Record<PmErrorCode, number> = {
  FORBIDDEN: 403,
  SELF_APPROVAL: 403,
  WRONG_APPROVER_ROLE: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 422,
  DUPLICATE_CODE: 409,
  ASSET_NOT_SCHEDULABLE: 409,
  INVALID_ASSIGNEE: 422,
  TEMPLATE_NOT_PUBLISHED: 409,
  TEMPLATE_EQUIPMENT_MISMATCH: 409,
  TEMPLATE_LOCKED: 409,
  INVALID_STATE: 409,
  STALE: 409,
  APPROVAL_NOT_PENDING: 409,
  NOT_DUE: 409,
  DUPLICATE_PM_WINDOW: 409,
  CONFIG_ERROR: 500,
};

export function pmErrorResponse(result: PmFailure): Response {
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
  code: PmErrorCode,
  message?: string,
  details?: Record<string, unknown>,
): PmFailure {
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
  return value === null || value === undefined ? null : value.toString();
}

function toDecimalOrNull(value: string | null | undefined): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  return new Prisma.Decimal(value);
}

function jakartaStart(date: string): Date {
  return new Date(`${date}T00:00:00.000+07:00`);
}

function jakartaEndExclusive(date: string): Date {
  return new Date(jakartaStart(date).getTime() + 24 * 60 * 60 * 1000);
}

function wibDateString(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function sameWibDay(a: Date, b: Date): boolean {
  return wibDateString(a) === wibDateString(b);
}

class TxAbort extends Error {
  failure: PmFailure;
  constructor(failure: PmFailure) {
    super("TX_ABORT");
    this.failure = failure;
  }
}

type Db = Prisma.TransactionClient | typeof prisma;

// ---------------------------------------------------------------------------
// Selects and mappers
// ---------------------------------------------------------------------------

const templateListSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  equipmentTypeId: true,
  version: true,
  status: true,
  maintenanceType: true,
  priority: true,
  estimatedDuration: true,
  requiresShutdown: true,
  operationalImpact: true,
  instructions: true,
  safetyInstructions: true,
  isActive: true,
  createdById: true,
  updatedById: true,
  createdAt: true,
  updatedAt: true,
  equipmentType: {
    select: {
      id: true,
      equipmentTypeCode: true,
      equipmentTypeName: true,
      equipmentFamily: true,
    },
  },
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
  _count: { select: { items: true, schedules: true } },
} as const;

const templateDetailSelect = {
  ...templateListSelect,
  items: {
    select: {
      id: true,
      templateId: true,
      sortOrder: true,
      title: true,
      instructions: true,
      itemType: true,
      isRequired: true,
      unit: true,
      minValue: true,
      maxValue: true,
      expectedObservation: true,
      safetyInstruction: true,
    },
    orderBy: { sortOrder: "asc" as const },
  },
} as const;

type TemplateListRow = Prisma.PmTemplateGetPayload<{ select: typeof templateListSelect }>;
type TemplateDetailRow = Prisma.PmTemplateGetPayload<{ select: typeof templateDetailSelect }>;

function mapTemplateListRow(row: TemplateListRow) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    equipmentTypeId: row.equipmentTypeId,
    equipmentType: {
      id: row.equipmentType.id,
      code: row.equipmentType.equipmentTypeCode,
      name: row.equipmentType.equipmentTypeName,
      family: row.equipmentType.equipmentFamily,
    },
    version: row.version,
    versionLabel: `v${row.version}`,
    status: row.status,
    maintenanceType: row.maintenanceType,
    priority: row.priority,
    estimatedDuration: row.estimatedDuration,
    requiresShutdown: row.requiresShutdown,
    operationalImpact: row.operationalImpact,
    instructions: row.instructions,
    safetyInstructions: row.safetyInstructions,
    isActive: row.isActive,
    createdById: row.createdById,
    updatedById: row.updatedById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    itemCount: row._count.items,
    scheduleCount: row._count.schedules,
  };
}

export type PmTemplateListDto = ReturnType<typeof mapTemplateListRow>;
export type PmTemplateDetailDto = ReturnType<typeof mapTemplateDetailRow>;

function mapTemplateDetailRow(row: TemplateDetailRow) {
  return {
    ...mapTemplateListRow(row),
    items: row.items.map((item) => ({
      id: item.id,
      templateId: item.templateId,
      sortOrder: item.sortOrder,
      title: item.title,
      instructions: item.instructions,
      itemType: item.itemType,
      isRequired: item.isRequired,
      unit: item.unit,
      minValue: decimalStr(item.minValue),
      maxValue: decimalStr(item.maxValue),
      expectedObservation: item.expectedObservation,
      safetyInstruction: item.safetyInstruction,
    })),
  };
}

const scheduleListSelect = {
  id: true,
  templateId: true,
  assetId: true,
  buildingId: true,
  frequencyType: true,
  frequencyValue: true,
  nextDue: true,
  lastCompletedAt: true,
  lastGeneratedAt: true,
  priority: true,
  status: true,
  requiresShutdown: true,
  operationalImpact: true,
  assignedToId: true,
  pendingChange: true,
  pendingReason: true,
  pendingRequestedById: true,
  pendingRequestedAt: true,
  pendingBaseStatus: true,
  pendingRequiresChief: true,
  pendingRequiresBm: true,
  pendingChiefApprovedById: true,
  pendingChiefApprovedAt: true,
  pendingBmApprovedById: true,
  pendingBmApprovedAt: true,
  createdById: true,
  updatedById: true,
  createdAt: true,
  updatedAt: true,
  template: {
    select: {
      id: true,
      code: true,
      name: true,
      version: true,
      maintenanceType: true,
      estimatedDuration: true,
      instructions: true,
      safetyInstructions: true,
      equipmentTypeId: true,
    },
  },
  asset: {
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      status: true,
      equipmentType: {
        select: {
          id: true,
          equipmentTypeCode: true,
          equipmentTypeName: true,
          equipmentFamily: true,
        },
      },
    },
  },
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  assignedTo: { select: { id: true, name: true } },
  pendingRequestedBy: { select: { id: true, name: true } },
  pendingChiefApprovedBy: { select: { id: true, name: true } },
  pendingBmApprovedBy: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
  _count: { select: { workOrders: true } },
} as const;

const scheduleDetailSelect = {
  ...scheduleListSelect,
  logs: {
    select: {
      id: true,
      scheduleId: true,
      action: true,
      fromStatus: true,
      toStatus: true,
      fromDate: true,
      toDate: true,
      reason: true,
      metadata: true,
      actorId: true,
      createdAt: true,
      actor: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  workOrders: {
    select: {
      id: true,
      title: true,
      status: true,
      dueAt: true,
      pmDueDate: true,
      pmTemplateVersion: true,
      createdAt: true,
      doneAt: true,
      closedAt: true,
      assignee: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" as const },
  },
} as const;

type ScheduleListRow = Prisma.PmScheduleGetPayload<{ select: typeof scheduleListSelect }>;
type ScheduleDetailRow = Prisma.PmScheduleGetPayload<{ select: typeof scheduleDetailSelect }>;

function mapScheduleListRow(row: ScheduleListRow) {
  const now = new Date();
  const today = jakartaStart(wibDateString(now));
  return {
    id: row.id,
    scheduleNumber: scheduleNumber(row.id),
    templateId: row.templateId,
    template: {
      id: row.template.id,
      code: row.template.code,
      name: row.template.name,
      version: row.template.version,
      versionLabel: `v${row.template.version}`,
      maintenanceType: row.template.maintenanceType,
      estimatedDuration: row.template.estimatedDuration,
    },
    assetId: row.assetId,
    asset: {
      id: row.asset.id,
      code: row.asset.assetCode,
      name: row.asset.assetName,
      status: row.asset.status,
      equipmentType: {
        id: row.asset.equipmentType.id,
        code: row.asset.equipmentType.equipmentTypeCode,
        name: row.asset.equipmentType.equipmentTypeName,
        family: row.asset.equipmentType.equipmentFamily,
      },
    },
    buildingId: row.buildingId,
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    frequencyType: row.frequencyType,
    frequencyValue: row.frequencyValue,
    nextDue: row.nextDue.toISOString(),
    lastCompletedAt: iso(row.lastCompletedAt),
    lastGeneratedAt: iso(row.lastGeneratedAt),
    priority: row.priority,
    status: row.status,
    isOverdue: row.status === "ACTIVE" && row.nextDue < today,
    isDueToday: row.status === "ACTIVE" && sameWibDay(row.nextDue, now),
    requiresShutdown: row.requiresShutdown,
    operationalImpact: row.operationalImpact,
    assignedToId: row.assignedToId,
    assignedTo: row.assignedTo,
    pendingChange: row.pendingChange ?? null,
    pendingReason: row.pendingReason,
    pendingRequestedById: row.pendingRequestedById,
    pendingRequestedBy: row.pendingRequestedBy,
    pendingRequestedAt: iso(row.pendingRequestedAt),
    pendingBaseStatus: row.pendingBaseStatus,
    pendingRequiresChief: row.pendingRequiresChief,
    pendingRequiresBm: row.pendingRequiresBm,
    pendingChiefApprovedById: row.pendingChiefApprovedById,
    pendingChiefApprovedBy: row.pendingChiefApprovedBy,
    pendingChiefApprovedAt: iso(row.pendingChiefApprovedAt),
    pendingBmApprovedById: row.pendingBmApprovedById,
    pendingBmApprovedBy: row.pendingBmApprovedBy,
    pendingBmApprovedAt: iso(row.pendingBmApprovedAt),
    createdById: row.createdById,
    createdBy: row.createdBy,
    updatedById: row.updatedById,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    workOrderCount: row._count.workOrders,
  };
}

export type PmScheduleListDto = ReturnType<typeof mapScheduleListRow>;
export type PmScheduleDetailDto = ReturnType<typeof mapScheduleDetailRow>;

function mapScheduleDetailRow(row: ScheduleDetailRow) {
  return {
    ...mapScheduleListRow(row),
    logs: row.logs.map((log) => ({
      id: log.id,
      scheduleId: log.scheduleId,
      action: log.action,
      fromStatus: log.fromStatus,
      toStatus: log.toStatus,
      fromDate: iso(log.fromDate),
      toDate: iso(log.toDate),
      reason: log.reason,
      metadata: log.metadata ?? null,
      actorId: log.actorId,
      actor: log.actor,
      createdAt: log.createdAt.toISOString(),
    })),
    workOrders: row.workOrders.map((wo) => ({
      id: wo.id,
      woNumber: `WO-${String(wo.id).padStart(6, "0")}`,
      title: wo.title,
      status: wo.status,
      dueAt: iso(wo.dueAt),
      pmDueDate: iso(wo.pmDueDate),
      pmTemplateVersion: wo.pmTemplateVersion,
      createdAt: wo.createdAt.toISOString(),
      doneAt: iso(wo.doneAt),
      closedAt: iso(wo.closedAt),
      assignee: wo.assignee,
    })),
  };
}

type PendingChange = {
  nextDue?: string;
  frequencyType?: PmFrequencyType;
  frequencyValue?: number | null;
  priority?: PmPriority;
  requiresShutdown?: boolean;
  operationalImpact?: boolean;
  assignedToId?: number | null;
};

function readPendingChange(value: Prisma.JsonValue | null): PendingChange {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const result: PendingChange = {};
  if (typeof source.nextDue === "string") result.nextDue = source.nextDue;
  if (typeof source.frequencyType === "string") result.frequencyType = source.frequencyType as PmFrequencyType;
  if (typeof source.frequencyValue === "number" || source.frequencyValue === null) {
    result.frequencyValue = source.frequencyValue as number | null;
  }
  if (typeof source.priority === "string") result.priority = source.priority as PmPriority;
  if (typeof source.requiresShutdown === "boolean") result.requiresShutdown = source.requiresShutdown;
  if (typeof source.operationalImpact === "boolean") result.operationalImpact = source.operationalImpact;
  if (typeof source.assignedToId === "number" || source.assignedToId === null) {
    result.assignedToId = source.assignedToId as number | null;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export async function listTemplates(
  actor: AuthContext,
  filters: PmTemplateListFilters,
): Promise<PmResult<{ rows: PmTemplateListDto[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const and: Prisma.PmTemplateWhereInput[] = [];
  if (filters.equipmentTypeId !== undefined) and.push({ equipmentTypeId: filters.equipmentTypeId });
  if (filters.status) and.push({ status: filters.status });
  if (filters.maintenanceType) and.push({ maintenanceType: filters.maintenanceType });
  if (filters.q) {
    and.push({
      OR: [
        { code: { contains: filters.q, mode: "insensitive" } },
        { name: { contains: filters.q, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.PmTemplateWhereInput = and.length > 0 ? { AND: and } : {};
  const orderBy: Prisma.PmTemplateOrderByWithRelationInput[] = [
    {
      [filters.sort === "updatedAt"
        ? "updatedAt"
        : filters.sort === "code"
          ? "code"
          : filters.sort === "name"
            ? "name"
            : "version"]: filters.order,
    } as Prisma.PmTemplateOrderByWithRelationInput,
    { id: filters.order },
  ];
  const [total, rows] = await Promise.all([
    prisma.pmTemplate.count({ where }),
    prisma.pmTemplate.findMany({
      where,
      select: templateListSelect,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: {
      rows: rows.map(mapTemplateListRow),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

async function fetchTemplateDetail(db: Db, id: number): Promise<PmTemplateDetailDto | null> {
  const row = await db.pmTemplate.findUnique({ where: { id }, select: templateDetailSelect });
  return row ? mapTemplateDetailRow(row) : null;
}

export async function getTemplate(actor: AuthContext, id: number): Promise<PmResult<PmTemplateDetailDto>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const dto = await fetchTemplateDetail(prisma, id);
  if (!dto) return fail("NOT_FOUND", "Template PM tidak ditemukan");
  return { ok: true, data: dto };
}

function mapItemCreate(item: CreateTemplateInput["items"] extends (infer T)[] | undefined ? T : never, index: number) {
  return {
    sortOrder: index + 1,
    title: item.title,
    instructions: item.instructions ?? null,
    itemType: item.itemType,
    isRequired: item.isRequired,
    unit: item.unit ?? null,
    minValue: toDecimalOrNull(item.minValue),
    maxValue: toDecimalOrNull(item.maxValue),
    expectedObservation: item.expectedObservation ?? null,
    safetyInstruction: item.safetyInstruction ?? null,
  };
}

export async function createTemplate(
  actor: AuthContext,
  input: CreateTemplateInput,
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmTemplateDetailDto>> {
  if (!can(actor, "pm:template-manage")) return fail("FORBIDDEN");
  const equipmentType = await prisma.equipmentType.findUnique({
    where: { id: input.equipmentTypeId },
    select: { id: true, isActive: true },
  });
  if (!equipmentType || !equipmentType.isActive) {
    return fail("INVALID_INPUT", "Equipment type tidak ditemukan atau tidak aktif", {
      field: "equipmentTypeId",
    });
  }
  try {
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.pmTemplate.findFirst({
        where: { code: input.code },
        select: { id: true },
      });
      if (existing) return fail("DUPLICATE_CODE", "Kode template sudah digunakan", { field: "code" });
      const template = await tx.pmTemplate.create({
        data: {
          code: input.code,
          name: input.name,
          description: input.description ?? null,
          equipmentTypeId: input.equipmentTypeId,
          version: 1,
          status: "DRAFT",
          maintenanceType: input.maintenanceType,
          priority: input.priority,
          estimatedDuration: input.estimatedDuration ?? null,
          requiresShutdown: input.requiresShutdown ?? false,
          operationalImpact: input.operationalImpact ?? false,
          instructions: input.instructions ?? null,
          safetyInstructions: input.safetyInstructions ?? null,
          createdById: actor.userId,
          updatedById: actor.userId,
          ...(input.items && input.items.length > 0
            ? { items: { create: input.items.map(mapItemCreate) } }
            : {}),
        },
        select: { id: true },
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "PM_TEMPLATE_CREATE",
          module: "pm",
          entityType: "pm_templates",
          entityId: template.id,
          newValues: {
            code: input.code,
            name: input.name,
            equipmentTypeId: input.equipmentTypeId,
            itemCount: input.items?.length ?? 0,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: await fetchTemplateDetail(tx, template.id) };
    });
    if (!created.ok) return created;
    if (!created.data) return fail("NOT_FOUND", "Template PM tidak ditemukan");
    return { ok: true, data: created.data };
  } catch (error) {
    if (isPrismaError(error, "P2002")) {
      return fail("DUPLICATE_CODE", "Kode template sudah digunakan", { field: "code" });
    }
    throw error;
  }
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === code
  );
}

export async function updateTemplate(
  actor: AuthContext,
  id: number,
  input: UpdateTemplateInput,
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmTemplateDetailDto>> {
  if (!can(actor, "pm:template-manage")) return fail("FORBIDDEN");
  if (input.equipmentTypeId !== undefined) {
    const equipmentType = await prisma.equipmentType.findUnique({
      where: { id: input.equipmentTypeId },
      select: { id: true, isActive: true },
    });
    if (!equipmentType || !equipmentType.isActive) {
      return fail("INVALID_INPUT", "Equipment type tidak ditemukan atau tidak aktif", {
        field: "equipmentTypeId",
      });
    }
  }
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.pmTemplate.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!current) return fail("NOT_FOUND", "Template PM tidak ditemukan");
    if (current.status !== "DRAFT") {
      return fail("TEMPLATE_LOCKED", "Template published/archived bersifat immutable; buat versi baru");
    }
    const expectedUpdatedAt = input.updatedAt ? new Date(input.updatedAt) : undefined;
    const updated = await tx.pmTemplate.updateMany({
      where: {
        id,
        status: "DRAFT",
        ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
      },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.equipmentTypeId !== undefined ? { equipmentTypeId: input.equipmentTypeId } : {}),
        ...(input.maintenanceType !== undefined ? { maintenanceType: input.maintenanceType } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.estimatedDuration !== undefined ? { estimatedDuration: input.estimatedDuration } : {}),
        ...(input.requiresShutdown !== undefined ? { requiresShutdown: input.requiresShutdown } : {}),
        ...(input.operationalImpact !== undefined ? { operationalImpact: input.operationalImpact } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        ...(input.safetyInstructions !== undefined ? { safetyInstructions: input.safetyInstructions } : {}),
        updatedById: actor.userId,
      },
    });
    if (updated.count === 0) return fail("STALE", "Template telah diperbarui. Muat ulang data.");
    if (input.items !== undefined) {
      await tx.pmTemplateItem.deleteMany({ where: { templateId: id } });
      if (input.items.length > 0) {
        await tx.pmTemplateItem.createMany({
          data: input.items.map(mapItemCreate).map((item) => ({ ...item, templateId: id })),
        });
      }
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "PM_TEMPLATE_UPDATE",
        module: "pm",
        entityType: "pm_templates",
        entityId: id,
        newValues: {
          name: input.name,
          equipmentTypeId: input.equipmentTypeId,
          itemCount: input.items?.length,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: await fetchTemplateDetail(tx, id) };
  });
  if (!result.ok) return result;
  if (!result.data) return fail("NOT_FOUND", "Template PM tidak ditemukan");
  return { ok: true, data: result.data };
}

export async function publishTemplate(
  actor: AuthContext,
  id: number,
  input: { updatedAt: string },
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmTemplateDetailDto>> {
  if (!can(actor, "pm:template-manage")) return fail("FORBIDDEN");
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.pmTemplate.findUnique({
      where: { id },
      select: { id: true, code: true, status: true, version: true },
    });
    if (!current) return fail("NOT_FOUND", "Template PM tidak ditemukan");
    if (current.status !== "DRAFT") {
      return fail("TEMPLATE_LOCKED", "Hanya template berstatus DRAFT yang dapat dipublish");
    }
    const itemCount = await tx.pmTemplateItem.count({ where: { templateId: id } });
    if (itemCount === 0) {
      return fail("INVALID_INPUT", "Template harus memiliki minimal satu checklist item");
    }
    const updated = await tx.pmTemplate.updateMany({
      where: { id, status: "DRAFT", updatedAt: new Date(input.updatedAt) },
      data: { status: "PUBLISHED", updatedById: actor.userId },
    });
    if (updated.count === 0) return fail("STALE", "Template telah diperbarui. Muat ulang data.");
    await tx.pmTemplate.updateMany({
      where: { code: current.code, status: "PUBLISHED", id: { not: id } },
      data: { status: "ARCHIVED" },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "PM_TEMPLATE_PUBLISH",
        module: "pm",
        entityType: "pm_templates",
        entityId: id,
        oldValues: { status: current.status, version: current.version },
        newValues: { status: "PUBLISHED", version: current.version },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: await fetchTemplateDetail(tx, id) };
  });
  if (!result.ok) return result;
  if (!result.data) return fail("NOT_FOUND", "Template PM tidak ditemukan");
  return { ok: true, data: result.data };
}

export async function createTemplateVersion(
  actor: AuthContext,
  id: number,
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmTemplateDetailDto>> {
  if (!can(actor, "pm:template-manage")) return fail("FORBIDDEN");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const source = await tx.pmTemplate.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          name: true,
          version: true,
          description: true,
          equipmentTypeId: true,
          maintenanceType: true,
          priority: true,
          estimatedDuration: true,
          requiresShutdown: true,
          operationalImpact: true,
          instructions: true,
          safetyInstructions: true,
          items: {
            select: {
              sortOrder: true,
              title: true,
              instructions: true,
              itemType: true,
              isRequired: true,
              unit: true,
              minValue: true,
              maxValue: true,
              expectedObservation: true,
              safetyInstruction: true,
            },
            orderBy: { sortOrder: "asc" },
          },
        },
      });
      if (!source) return fail("NOT_FOUND", "Template PM tidak ditemukan");
      const latest = await tx.pmTemplate.aggregate({
        where: { code: source.code },
        _max: { version: true },
      });
      const nextVersion = (latest._max.version ?? source.version) + 1;
      const created = await tx.pmTemplate.create({
        data: {
          code: source.code,
          name: source.name,
          description: source.description,
          equipmentTypeId: source.equipmentTypeId,
          version: nextVersion,
          status: "DRAFT",
          maintenanceType: source.maintenanceType,
          priority: source.priority,
          estimatedDuration: source.estimatedDuration,
          requiresShutdown: source.requiresShutdown,
          operationalImpact: source.operationalImpact,
          instructions: source.instructions,
          safetyInstructions: source.safetyInstructions,
          createdById: actor.userId,
          updatedById: actor.userId,
          items: {
            create: source.items.map((item) => ({
              sortOrder: item.sortOrder,
              title: item.title,
              instructions: item.instructions,
              itemType: item.itemType,
              isRequired: item.isRequired,
              unit: item.unit,
              minValue: item.minValue,
              maxValue: item.maxValue,
              expectedObservation: item.expectedObservation,
              safetyInstruction: item.safetyInstruction,
            })),
          },
        },
        select: { id: true },
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "PM_TEMPLATE_VERSION",
          module: "pm",
          entityType: "pm_templates",
          entityId: created.id,
          newValues: { code: source.code, version: nextVersion, sourceId: source.id },
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: await fetchTemplateDetail(tx, created.id) };
    });
    if (!result.ok) return result;
    if (!result.data) return fail("NOT_FOUND", "Template PM tidak ditemukan");
    return { ok: true, data: result.data };
  } catch (error) {
    if (isPrismaError(error, "P2002")) {
      return fail("STALE", "Versi template bentrok. Muat ulang data.");
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Schedules: read & stats
// ---------------------------------------------------------------------------

function buildScheduleWhere(
  actor: AuthContext,
  filters: Partial<PmScheduleListFilters>,
): Prisma.PmScheduleWhereInput {
  const and: Prisma.PmScheduleWhereInput[] = [pmScope(actor)];
  const now = new Date();
  const today = jakartaStart(wibDateString(now));
  if (filters.status && filters.status.length > 0) and.push({ status: { in: filters.status } });
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.assetId !== undefined) and.push({ assetId: filters.assetId });
  if (filters.templateId !== undefined) and.push({ templateId: filters.templateId });
  if (filters.equipmentTypeId !== undefined) {
    and.push({ asset: { equipmentTypeId: filters.equipmentTypeId } });
  }
  if (filters.frequencyType) and.push({ frequencyType: filters.frequencyType });
  if (filters.priority) and.push({ priority: filters.priority });
  if (filters.maintenanceType) and.push({ template: { maintenanceType: filters.maintenanceType } });
  if (filters.family) {
    and.push({ asset: { equipmentType: { equipmentFamily: filters.family } } });
  }
  if (filters.overdue) {
    and.push({ status: "ACTIVE", nextDue: { lt: today } });
  }
  if (filters.upcoming) {
    and.push({ status: "ACTIVE", nextDue: { gte: today } });
  }
  if (filters.from) and.push({ nextDue: { gte: jakartaStart(filters.from) } });
  if (filters.to) and.push({ nextDue: { lt: jakartaEndExclusive(filters.to) } });
  if (filters.q) {
    const q = filters.q;
    const or: Prisma.PmScheduleWhereInput[] = [
      { template: { code: { contains: q, mode: "insensitive" } } },
      { template: { name: { contains: q, mode: "insensitive" } } },
      { asset: { assetCode: { contains: q, mode: "insensitive" } } },
      { asset: { assetName: { contains: q, mode: "insensitive" } } },
    ];
    const match = /^(?:PM-?)?(\d+)$/i.exec(q);
    if (match) {
      const numeric = Number.parseInt(match[1], 10);
      if (numeric > 0) or.push({ id: numeric });
    }
    and.push({ OR: or });
  }
  return { AND: and };
}

function scheduleOrderBy(
  sort: PmScheduleListFilters["sort"],
  order: "asc" | "desc",
): Prisma.PmScheduleOrderByWithRelationInput[] {
  const direction: Prisma.SortOrder = order;
  const primary: Prisma.PmScheduleOrderByWithRelationInput =
    sort === "createdAt"
      ? { createdAt: direction }
      : sort === "priority"
        ? { priority: direction }
        : sort === "status"
          ? { status: direction }
          : { nextDue: direction };
  return [primary, { id: direction }];
}

export async function listSchedules(
  actor: AuthContext,
  filters: PmScheduleListFilters,
): Promise<PmResult<{ rows: PmScheduleListDto[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const where = buildScheduleWhere(actor, filters);
  const [total, rows] = await Promise.all([
    prisma.pmSchedule.count({ where }),
    prisma.pmSchedule.findMany({
      where,
      select: scheduleListSelect,
      orderBy: scheduleOrderBy(filters.sort, filters.order),
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: {
      rows: rows.map(mapScheduleListRow),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

export async function calendarSchedules(
  actor: AuthContext,
  filters: Partial<PmScheduleListFilters> & { from: string; to: string },
): Promise<PmResult<PmScheduleListDto[]>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const where = buildScheduleWhere(actor, filters);
  const rows = await prisma.pmSchedule.findMany({
    where,
    select: scheduleListSelect,
    orderBy: [{ nextDue: "asc" }, { id: "asc" }],
    take: 500,
  });
  return { ok: true, data: rows.map(mapScheduleListRow) };
}

async function fetchScheduleDetail(
  db: Db,
  actor: AuthContext,
  id: number,
): Promise<PmScheduleDetailDto | null> {
  const row = await db.pmSchedule.findFirst({
    where: { AND: [pmScope(actor), { id }] },
    select: scheduleDetailSelect,
  });
  return row ? mapScheduleDetailRow(row) : null;
}

export async function getSchedule(actor: AuthContext, id: number): Promise<PmResult<PmScheduleDetailDto>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const dto = await fetchScheduleDetail(prisma, actor, id);
  if (!dto) return fail("NOT_FOUND", "Jadwal PM tidak ditemukan");
  return { ok: true, data: dto };
}

export type PmStats = {
  totalSchedules: number;
  activeSchedules: number;
  pendingApproval: number;
  upcoming: number;
  overdue: number;
  dueToday: number;
  generatedWos: number;
  completedMaintenance: number;
  complianceRate: number | null;
  eligibleDue: number;
  onTimeCompleted: number;
  overdueRate: number | null;
  assetsTotal: number;
  assetsWithoutActivePlan: number;
  pendingMyApproval: number;
};

export async function getPmStats(actor: AuthContext): Promise<PmResult<PmStats>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const scope = pmScope(actor);
  const now = new Date();
  const today = jakartaStart(wibDateString(now));
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  const in30Days = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
  const assetWhere = assetScope(actor);
  const woScopeWhere: Prisma.WorkOrderWhereInput = {
    AND: [{ pmScheduleId: { not: null } }, { pmSchedule: { is: scope } }],
  };
  const approvalFilter: Prisma.PmScheduleWhereInput =
    actor.role === "CHIEF"
      ? { pendingRequiresChief: true, pendingChiefApprovedAt: null }
      : actor.role === "BUILDING_MANAGER"
        ? { pendingRequiresBm: true, pendingBmApprovedAt: null }
        : { id: { in: [] } };

  const [
    groups,
    dueToday,
    overdue,
    upcoming,
    generatedWos,
    completedMaintenance,
    eligibleWos,
    assetsTotal,
    assetsWithoutActivePlan,
    pendingMyApproval,
  ] = await Promise.all([
    prisma.pmSchedule.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    prisma.pmSchedule.count({
      where: { AND: [scope, { status: "ACTIVE", nextDue: { gte: today, lt: tomorrow } }] },
    }),
    prisma.pmSchedule.count({
      where: { AND: [scope, { status: "ACTIVE", nextDue: { lt: today } }] },
    }),
    prisma.pmSchedule.count({
      where: { AND: [scope, { status: "ACTIVE", nextDue: { gte: today, lt: in30Days } }] },
    }),
    prisma.workOrder.count({ where: woScopeWhere }),
    prisma.workOrder.count({
      where: { AND: [woScopeWhere, { status: { in: ["VERIFIED", "CLOSED"] } }] },
    }),
    prisma.workOrder.findMany({
      where: {
        AND: [
          woScopeWhere,
          { pmDueDate: { not: null, lte: now } },
          { status: { not: "CANCELLED" } },
        ],
      },
      select: { pmDueDate: true, doneAt: true },
    }),
    prisma.asset.count({ where: assetWhere }),
    prisma.asset.count({
      where: {
        AND: [assetWhere, { pmSchedules: { none: { status: "ACTIVE" } } }],
      },
    }),
    prisma.pmSchedule.count({
      where: { AND: [scope, { status: "PENDING_APPROVAL" }, approvalFilter] },
    }),
  ]);

  const countStatus = (status: PmScheduleStatus) =>
    groups.find((group) => group.status === status)?._count._all ?? 0;
  const totalSchedules = groups.reduce((sum, group) => sum + group._count._all, 0);
  const activeSchedules = countStatus("ACTIVE");
  const eligibleDue = eligibleWos.length;
  const onTimeCompleted = eligibleWos.filter(
    (wo) => wo.doneAt !== null && wo.pmDueDate !== null && wo.doneAt <= wo.pmDueDate,
  ).length;
  const complianceRate =
    eligibleDue === 0 ? null : Math.round((onTimeCompleted / eligibleDue) * 1000) / 10;
  const overdueRate =
    activeSchedules === 0 ? null : Math.round((overdue / activeSchedules) * 1000) / 10;

  return {
    ok: true,
    data: {
      totalSchedules,
      activeSchedules,
      pendingApproval: countStatus("PENDING_APPROVAL"),
      upcoming,
      overdue,
      dueToday,
      generatedWos,
      completedMaintenance,
      complianceRate,
      eligibleDue,
      onTimeCompleted,
      overdueRate,
      assetsTotal,
      assetsWithoutActivePlan,
      pendingMyApproval,
    },
  };
}

export async function listRecentActivity(
  actor: AuthContext,
  limit = 10,
): Promise<
  PmResult<
    {
      id: number;
      action: string;
      reason: string | null;
      createdAt: string;
      actor: { id: number; name: string } | null;
      scheduleId: number;
      scheduleNumber: string;
      templateName: string;
      assetName: string;
    }[]
  >
> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const rows = await prisma.pmScheduleLog.findMany({
    where: { schedule: { is: pmScope(actor) } },
    select: {
      id: true,
      action: true,
      reason: true,
      createdAt: true,
      actor: { select: { id: true, name: true } },
      schedule: {
        select: {
          id: true,
          template: { select: { name: true } },
          asset: { select: { assetName: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 50),
  });
  return {
    ok: true,
    data: rows.map((row) => ({
      id: row.id,
      action: row.action,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      actor: row.actor,
      scheduleId: row.schedule.id,
      scheduleNumber: scheduleNumber(row.schedule.id),
      templateName: row.schedule.template.name,
      assetName: row.schedule.asset.assetName,
    })),
  };
}

export async function listAssetsWithoutActivePlan(
  actor: AuthContext,
  limit = 10,
): Promise<
  PmResult<
    { id: number; code: string; name: string; buildingName: string; equipmentTypeName: string }[]
  >
> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const rows = await prisma.asset.findMany({
    where: {
      AND: [assetScope(actor), { pmSchedules: { none: { status: "ACTIVE" } } }],
    },
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      building: { select: { buildingName: true } },
      equipmentType: { select: { equipmentTypeName: true } },
    },
    orderBy: { assetCode: "asc" },
    take: Math.min(Math.max(limit, 1), 50),
  });
  return {
    ok: true,
    data: rows.map((row) => ({
      id: row.id,
      code: row.assetCode,
      name: row.assetName,
      buildingName: row.building.buildingName,
      equipmentTypeName: row.equipmentType.equipmentTypeName,
    })),
  };
}

// ---------------------------------------------------------------------------
// Schedule writes: create / update / reschedule
// ---------------------------------------------------------------------------

async function validateAssigneeTx(
  tx: Prisma.TransactionClient,
  buildingId: number,
  assigneeId: number | null | undefined,
): Promise<boolean> {
  if (assigneeId === null || assigneeId === undefined) return true;
  const user = await tx.user.findFirst({
    where: {
      id: assigneeId,
      isActive: true,
      role: { code: "TECHNICIAN" },
      buildings: { some: { buildingId } },
    },
    select: { id: true },
  });
  return user !== null;
}

export async function createSchedule(
  actor: AuthContext,
  input: CreateScheduleInput,
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmScheduleDetailDto>> {
  if (!can(actor, "pm:schedule-create")) return fail("FORBIDDEN");
  const frequencyValue = normalizeFrequencyValue(input.frequencyType, input.frequencyValue);
  const nextDue = parsePmDate(input.nextDue);
  if (!Number.isFinite(nextDue.getTime())) return fail("INVALID_INPUT", "nextDue tidak valid");
  const created = await prisma.$transaction(async (tx) => {
    const template = await tx.pmTemplate.findUnique({
      where: { id: input.templateId },
      select: {
        id: true,
        code: true,
        version: true,
        status: true,
        isActive: true,
        equipmentTypeId: true,
        priority: true,
        requiresShutdown: true,
        operationalImpact: true,
      },
    });
    if (!template) return fail("NOT_FOUND", "Template PM tidak ditemukan");
    if (template.status !== "PUBLISHED" || !template.isActive) {
      return fail("TEMPLATE_NOT_PUBLISHED", "Template harus berstatus PUBLISHED dan aktif");
    }
    const asset = await tx.asset.findFirst({
      where: { AND: [{ id: input.assetId }, assetScope(actor)] },
      select: {
        id: true,
        assetCode: true,
        assetName: true,
        buildingId: true,
        equipmentTypeId: true,
        status: true,
      },
    });
    if (!asset) return fail("NOT_FOUND", "Aset tidak ditemukan");
    if (asset.status !== "ACTIVE") {
      return fail("ASSET_NOT_SCHEDULABLE", "Aset OUT_OF_SERVICE/RETIRED tidak dapat dijadwalkan");
    }
    if (asset.equipmentTypeId !== template.equipmentTypeId) {
      return fail(
        "TEMPLATE_EQUIPMENT_MISMATCH",
        "Template PM tidak sesuai dengan equipment type aset",
      );
    }
    const assigneeOk = await validateAssigneeTx(tx, asset.buildingId, input.assignedToId);
    if (!assigneeOk) return fail("INVALID_ASSIGNEE", "Petugas tidak valid untuk gedung aset");

    const requiresShutdown = input.requiresShutdown ?? template.requiresShutdown;
    const operationalImpact = input.operationalImpact ?? template.operationalImpact;
    const priority = input.priority ?? template.priority;
    const needsChief = actor.role === "SUPERVISOR";
    const needsBm = requiresShutdown || operationalImpact;
    const pending = needsChief || needsBm;
    const status: PmScheduleStatus = pending ? "PENDING_APPROVAL" : "ACTIVE";
    const reason = pending
      ? input.reason ?? (needsChief ? "Pengajuan jadwal oleh Supervisor" : "Persetujuan operasional Building Manager")
      : input.reason ?? null;

    const schedule = await tx.pmSchedule.create({
      data: {
        templateId: template.id,
        assetId: asset.id,
        buildingId: asset.buildingId,
        frequencyType: input.frequencyType,
        frequencyValue,
        nextDue,
        priority,
        status,
        requiresShutdown,
        operationalImpact,
        assignedToId: input.assignedToId ?? null,
        pendingBaseStatus: pending ? null : null,
        pendingReason: pending ? reason : null,
        pendingRequestedById: pending ? actor.userId : null,
        pendingRequestedAt: pending ? new Date() : null,
        pendingRequiresChief: pending && needsChief,
        pendingRequiresBm: pending && needsBm,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
      select: { id: true },
    });
    await tx.pmScheduleLog.create({
      data: {
        scheduleId: schedule.id,
        action: pending ? "CREATE_SUBMIT" : "CREATE",
        fromStatus: null,
        toStatus: status,
        fromDate: null,
        toDate: nextDue,
        reason,
        metadata: {
          templateVersion: template.version,
          requiresShutdown,
          operationalImpact,
          pendingRequiresChief: pending && needsChief,
          pendingRequiresBm: pending && needsBm,
        },
        actorId: actor.userId,
      },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "PM_SCHEDULE_CREATE",
        module: "pm",
        entityType: "pm_schedules",
        entityId: schedule.id,
        newValues: {
          templateId: template.id,
          templateVersion: template.version,
          assetId: asset.id,
          buildingId: asset.buildingId,
          frequencyType: input.frequencyType,
          frequencyValue,
          nextDue: nextDue.toISOString(),
          status,
          requiresShutdown,
          operationalImpact,
          assignedToId: input.assignedToId ?? null,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, id: schedule.id };
  });
  if (!created.ok) return created;
  return getSchedule(actor, created.id);
}

export async function updateSchedule(
  actor: AuthContext,
  id: number,
  input: UpdateScheduleInput,
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmScheduleDetailDto>> {
  if (!can(actor, "pm:schedule-update")) return fail("FORBIDDEN");
  const nextFrequencyValue =
    input.frequencyType !== undefined
      ? normalizeFrequencyValue(input.frequencyType, input.frequencyValue)
      : undefined;
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.pmSchedule.findFirst({
      where: { AND: [pmScope(actor), { id }] },
      select: {
        id: true,
        status: true,
        frequencyType: true,
        frequencyValue: true,
        priority: true,
        requiresShutdown: true,
        operationalImpact: true,
        assignedToId: true,
        nextDue: true,
        updatedAt: true,
        buildingId: true,
        asset: { select: { status: true } },
      },
    });
    if (!current) return fail("NOT_FOUND", "Jadwal PM tidak ditemukan");
    if (current.status === "PENDING_APPROVAL") {
      return fail("INVALID_STATE", "Jadwal sedang menunggu persetujuan");
    }
    if (current.status === "CANCELLED") {
      return fail("INVALID_STATE", "Jadwal yang dibatalkan tidak dapat diubah");
    }
    if (current.asset.status !== "ACTIVE") {
      return fail("ASSET_NOT_SCHEDULABLE", "Aset OUT_OF_SERVICE/RETIRED tidak dapat dijadwalkan");
    }
    if (input.assignedToId !== undefined) {
      const ok = await validateAssigneeTx(tx, current.buildingId, input.assignedToId);
      if (!ok) return fail("INVALID_ASSIGNEE", "Petugas tidak valid untuk gedung aset");
    }
    const frequencyType = input.frequencyType ?? current.frequencyType;
    let frequencyValue =
      input.frequencyValue !== undefined
        ? nextFrequencyValue ?? null
        : input.frequencyType !== undefined
          ? nextFrequencyValue ?? null
          : current.frequencyValue;
    if (frequencyType === "CUSTOM_DAYS") {
      frequencyValue = normalizeFrequencyValue(frequencyType, frequencyValue);
    } else {
      frequencyValue = null;
    }
    const proposed = {
      frequencyType,
      frequencyValue,
      priority: input.priority ?? current.priority,
      requiresShutdown: input.requiresShutdown ?? current.requiresShutdown,
      operationalImpact: input.operationalImpact ?? current.operationalImpact,
      assignedToId: input.assignedToId !== undefined ? input.assignedToId : current.assignedToId,
    };
    const needsChief = actor.role === "SUPERVISOR";
    const needsBm = proposed.requiresShutdown || proposed.operationalImpact;
    const pending = needsChief || needsBm;
    const expectedUpdatedAt = new Date(input.updatedAt);
    const reason = input.reason ?? null;

    if (pending) {
      const pendingChange: PendingChange = {
        frequencyType: proposed.frequencyType,
        frequencyValue: proposed.frequencyValue,
        priority: proposed.priority,
        requiresShutdown: proposed.requiresShutdown,
        operationalImpact: proposed.operationalImpact,
        assignedToId: proposed.assignedToId,
      };
      const updated = await tx.pmSchedule.updateMany({
        where: { id, status: current.status, updatedAt: expectedUpdatedAt },
        data: {
          status: "PENDING_APPROVAL",
          pendingChange: pendingChange as Prisma.InputJsonValue,
          pendingReason: reason ?? (needsChief ? "Perubahan jadwal oleh Supervisor" : "Perubahan berdampak operasional"),
          pendingRequestedById: actor.userId,
          pendingRequestedAt: new Date(),
          pendingBaseStatus: current.status,
          pendingRequiresChief: needsChief,
          pendingRequiresBm: needsBm,
          pendingChiefApprovedById: null,
          pendingChiefApprovedAt: null,
          pendingBmApprovedById: null,
          pendingBmApprovedAt: null,
          updatedById: actor.userId,
        },
      });
      if (updated.count === 0) return fail("STALE", "Jadwal telah diperbarui. Muat ulang data.");
      await tx.pmScheduleLog.create({
        data: {
          scheduleId: id,
          action: "UPDATE_SUBMIT",
          fromStatus: current.status,
          toStatus: "PENDING_APPROVAL",
          fromDate: current.nextDue,
          toDate: current.nextDue,
          reason: reason ?? (needsChief ? "Perubahan jadwal oleh Supervisor" : "Perubahan berdampak operasional"),
          metadata: pendingChange as Prisma.InputJsonValue,
          actorId: actor.userId,
        },
      });
    } else {
      const updated = await tx.pmSchedule.updateMany({
        where: { id, status: current.status, updatedAt: expectedUpdatedAt },
        data: {
          frequencyType: proposed.frequencyType,
          frequencyValue: proposed.frequencyValue,
          priority: proposed.priority,
          requiresShutdown: proposed.requiresShutdown,
          operationalImpact: proposed.operationalImpact,
          assignedToId: proposed.assignedToId,
          updatedById: actor.userId,
        },
      });
      if (updated.count === 0) return fail("STALE", "Jadwal telah diperbarui. Muat ulang data.");
      await tx.pmScheduleLog.create({
        data: {
          scheduleId: id,
          action: "UPDATE",
          fromStatus: current.status,
          toStatus: current.status,
          fromDate: current.nextDue,
          toDate: current.nextDue,
          reason,
          metadata: {
            frequencyType: proposed.frequencyType,
            frequencyValue: proposed.frequencyValue,
            priority: proposed.priority,
            requiresShutdown: proposed.requiresShutdown,
            operationalImpact: proposed.operationalImpact,
            assignedToId: proposed.assignedToId,
          },
          actorId: actor.userId,
        },
      });
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: pending ? "PM_SCHEDULE_UPDATE_SUBMIT" : "PM_SCHEDULE_UPDATE",
        module: "pm",
        entityType: "pm_schedules",
        entityId: id,
        newValues: {
          ...proposed,
          pending,
          pendingRequiresChief: pending && needsChief,
          pendingRequiresBm: pending && needsBm,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, id };
  });
  if (!result.ok) return result;
  return getSchedule(actor, id);
}

export async function rescheduleSchedule(
  actor: AuthContext,
  id: number,
  input: { nextDue: string; reason: string; updatedAt: string },
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmScheduleDetailDto>> {
  if (!can(actor, "pm:reschedule")) return fail("FORBIDDEN");
  const nextDue = parsePmDate(input.nextDue);
  if (!Number.isFinite(nextDue.getTime())) return fail("INVALID_INPUT", "nextDue tidak valid");
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.pmSchedule.findFirst({
      where: { AND: [pmScope(actor), { id }] },
      select: {
        id: true,
        status: true,
        nextDue: true,
        requiresShutdown: true,
        operationalImpact: true,
        updatedAt: true,
        asset: { select: { status: true } },
      },
    });
    if (!current) return fail("NOT_FOUND", "Jadwal PM tidak ditemukan");
    if (current.status === "PENDING_APPROVAL") {
      return fail("INVALID_STATE", "Jadwal sedang menunggu persetujuan");
    }
    if (current.status === "CANCELLED") {
      return fail("INVALID_STATE", "Jadwal yang dibatalkan tidak dapat dijadwalkan ulang");
    }
    if (current.asset.status !== "ACTIVE") {
      return fail("ASSET_NOT_SCHEDULABLE", "Aset OUT_OF_SERVICE/RETIRED tidak dapat dijadwalkan");
    }
    const expectedUpdatedAt = new Date(input.updatedAt);
    const needsChief = actor.role === "SUPERVISOR";
    const needsBm = current.requiresShutdown || current.operationalImpact;
    const pending = needsChief || needsBm;
    if (pending) {
      const pendingChange: PendingChange = { nextDue: nextDue.toISOString() };
      const updated = await tx.pmSchedule.updateMany({
        where: { id, status: current.status, updatedAt: expectedUpdatedAt },
        data: {
          status: "PENDING_APPROVAL",
          pendingChange: pendingChange as Prisma.InputJsonValue,
          pendingReason: input.reason,
          pendingRequestedById: actor.userId,
          pendingRequestedAt: new Date(),
          pendingBaseStatus: current.status,
          pendingRequiresChief: needsChief,
          pendingRequiresBm: needsBm,
          pendingChiefApprovedById: null,
          pendingChiefApprovedAt: null,
          pendingBmApprovedById: null,
          pendingBmApprovedAt: null,
          updatedById: actor.userId,
        },
      });
      if (updated.count === 0) return fail("STALE", "Jadwal telah diperbarui. Muat ulang data.");
      await tx.pmScheduleLog.create({
        data: {
          scheduleId: id,
          action: "RESCHEDULE_REQUEST",
          fromStatus: current.status,
          toStatus: "PENDING_APPROVAL",
          fromDate: current.nextDue,
          toDate: nextDue,
          reason: input.reason,
          metadata: {
            pendingRequiresChief: needsChief,
            pendingRequiresBm: needsBm,
          },
          actorId: actor.userId,
        },
      });
    } else {
      const updated = await tx.pmSchedule.updateMany({
        where: { id, status: current.status, updatedAt: expectedUpdatedAt },
        data: { nextDue, updatedById: actor.userId },
      });
      if (updated.count === 0) return fail("STALE", "Jadwal telah diperbarui. Muat ulang data.");
      await tx.pmScheduleLog.create({
        data: {
          scheduleId: id,
          action: "RESCHEDULE",
          fromStatus: current.status,
          toStatus: current.status,
          fromDate: current.nextDue,
          toDate: nextDue,
          reason: input.reason,
          actorId: actor.userId,
        },
      });
    }
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: pending ? "PM_RESCHEDULE_REQUEST" : "PM_RESCHEDULE",
        module: "pm",
        entityType: "pm_schedules",
        entityId: id,
        oldValues: { nextDue: current.nextDue.toISOString() },
        newValues: { nextDue: nextDue.toISOString(), reason: input.reason, pending },
        reason: input.reason,
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, id };
  });
  if (!result.ok) return result;
  return getSchedule(actor, id);
}

// ---------------------------------------------------------------------------
// Approval / rejection
// ---------------------------------------------------------------------------

export async function approveSchedule(
  actor: AuthContext,
  id: number,
  input: { updatedAt: string; note?: string | null },
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmScheduleDetailDto>> {
  if (!can(actor, "pm:schedule-approve")) return fail("FORBIDDEN");
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.pmSchedule.findFirst({
      where: { AND: [pmScope(actor), { id }] },
      select: {
        id: true,
        status: true,
        nextDue: true,
        pendingChange: true,
        pendingRequestedById: true,
        pendingBaseStatus: true,
        pendingRequiresChief: true,
        pendingRequiresBm: true,
        pendingChiefApprovedAt: true,
        pendingBmApprovedAt: true,
        updatedAt: true,
      },
    });
    if (!current) return fail("NOT_FOUND", "Jadwal PM tidak ditemukan");
    if (current.status !== "PENDING_APPROVAL") {
      return fail("APPROVAL_NOT_PENDING", "Tidak ada perubahan jadwal yang menunggu persetujuan");
    }
    if (current.pendingRequestedById === actor.userId) {
      return fail("SELF_APPROVAL", "Pemohon perubahan tidak dapat menyetujui perubahannya sendiri");
    }
    const isChief = actor.role === "CHIEF";
    const isBm = actor.role === "BUILDING_MANAGER";
    if (!isChief && !isBm) return fail("WRONG_APPROVER_ROLE", "Role tidak berwenang menyetujui jadwal");
    if (isChief && !current.pendingRequiresChief) {
      return fail("WRONG_APPROVER_ROLE", "Persetujuan Chief tidak diperlukan untuk perubahan ini");
    }
    if (isBm && !current.pendingRequiresBm) {
      return fail("WRONG_APPROVER_ROLE", "Persetujuan Building Manager tidak diperlukan untuk perubahan ini");
    }
    if (isChief && current.pendingChiefApprovedAt !== null) {
      return fail("INVALID_STATE", "Perubahan ini sudah disetujui Chief");
    }
    if (isBm && current.pendingBmApprovedAt !== null) {
      return fail("INVALID_STATE", "Perubahan ini sudah disetujui Building Manager");
    }
    const now = new Date();
    const chiefAt = isChief ? now : current.pendingChiefApprovedAt;
    const bmAt = isBm ? now : current.pendingBmApprovedAt;
    const done =
      (!current.pendingRequiresChief || chiefAt !== null) &&
      (!current.pendingRequiresBm || bmAt !== null);
    const pendingChange = readPendingChange(current.pendingChange);
    const expectedUpdatedAt = new Date(input.updatedAt);
    const targetStatus: PmScheduleStatus = done
      ? current.pendingBaseStatus ?? "ACTIVE"
      : "PENDING_APPROVAL";
    const clearPending = {
      pendingChange: Prisma.DbNull,
      pendingReason: null,
      pendingRequestedById: null,
      pendingRequestedAt: null,
      pendingBaseStatus: null,
      pendingRequiresChief: false,
      pendingRequiresBm: false,
      pendingChiefApprovedById: null,
      pendingChiefApprovedAt: null,
      pendingBmApprovedById: null,
      pendingBmApprovedAt: null,
    };
    const applyChange: Prisma.PmScheduleUncheckedUpdateManyInput = {};
    if (done) {
      if (pendingChange.nextDue !== undefined) {
        const parsed = parsePmDate(pendingChange.nextDue);
        if (Number.isFinite(parsed.getTime())) applyChange.nextDue = parsed;
      }
      if (pendingChange.frequencyType !== undefined) applyChange.frequencyType = pendingChange.frequencyType;
      if (pendingChange.frequencyValue !== undefined) applyChange.frequencyValue = pendingChange.frequencyValue;
      if (pendingChange.priority !== undefined) applyChange.priority = pendingChange.priority;
      if (pendingChange.requiresShutdown !== undefined) applyChange.requiresShutdown = pendingChange.requiresShutdown;
      if (pendingChange.operationalImpact !== undefined) applyChange.operationalImpact = pendingChange.operationalImpact;
      if (pendingChange.assignedToId !== undefined) applyChange.assignedToId = pendingChange.assignedToId;
    }
    const updated = await tx.pmSchedule.updateMany({
      where: { id, status: "PENDING_APPROVAL", updatedAt: expectedUpdatedAt },
      data: {
        ...(done ? { ...clearPending, ...applyChange, status: targetStatus } : {}),
        ...(!done
          ? isChief
            ? { pendingChiefApprovedById: actor.userId, pendingChiefApprovedAt: now }
            : { pendingBmApprovedById: actor.userId, pendingBmApprovedAt: now }
          : {}),
        updatedById: actor.userId,
      },
    });
    if (updated.count === 0) return fail("STALE", "Jadwal telah diperbarui. Muat ulang data.");
    await tx.pmScheduleLog.create({
      data: {
        scheduleId: id,
        action: done ? "APPROVE" : "APPROVAL_PARTIAL",
        fromStatus: "PENDING_APPROVAL",
        toStatus: targetStatus,
        fromDate: current.nextDue,
        toDate:
          pendingChange.nextDue !== undefined ? parsePmDate(pendingChange.nextDue) : current.nextDue,
        reason: input.note ?? null,
        metadata: {
          role: actor.role,
          done,
          pendingRequiresChief: current.pendingRequiresChief,
          pendingRequiresBm: current.pendingRequiresBm,
          applied: done ? pendingChange : null,
        },
        actorId: actor.userId,
      },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: done ? "PM_SCHEDULE_APPROVE" : "PM_SCHEDULE_APPROVAL_PARTIAL",
        module: "pm",
        entityType: "pm_schedules",
        entityId: id,
        oldValues: { status: current.status, nextDue: current.nextDue.toISOString() },
        newValues: { status: targetStatus, applied: done ? pendingChange : null, role: actor.role },
        reason: input.note ?? null,
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, id };
  });
  if (!result.ok) return result;
  return getSchedule(actor, id);
}

export async function rejectSchedule(
  actor: AuthContext,
  id: number,
  input: { updatedAt: string; reason: string },
  meta?: Partial<AuditMeta>,
): Promise<PmResult<PmScheduleDetailDto>> {
  if (!can(actor, "pm:schedule-approve")) return fail("FORBIDDEN");
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.pmSchedule.findFirst({
      where: { AND: [pmScope(actor), { id }] },
      select: {
        id: true,
        status: true,
        nextDue: true,
        pendingChange: true,
        pendingRequestedById: true,
        pendingBaseStatus: true,
        pendingRequiresChief: true,
        pendingRequiresBm: true,
        updatedAt: true,
      },
    });
    if (!current) return fail("NOT_FOUND", "Jadwal PM tidak ditemukan");
    if (current.status !== "PENDING_APPROVAL") {
      return fail("APPROVAL_NOT_PENDING", "Tidak ada perubahan jadwal yang menunggu persetujuan");
    }
    if (current.pendingRequestedById === actor.userId) {
      return fail("SELF_APPROVAL", "Pemohon perubahan tidak dapat menolak perubahannya sendiri");
    }
    const isChief = actor.role === "CHIEF";
    const isBm = actor.role === "BUILDING_MANAGER";
    if (!isChief && !isBm) return fail("WRONG_APPROVER_ROLE", "Role tidak berwenang menolak jadwal");
    if (isChief && !current.pendingRequiresChief) {
      return fail("WRONG_APPROVER_ROLE", "Role Chief tidak diperlukan untuk perubahan ini");
    }
    if (isBm && !current.pendingRequiresBm) {
      return fail("WRONG_APPROVER_ROLE", "Role Building Manager tidak diperlukan untuk perubahan ini");
    }
    const targetStatus: PmScheduleStatus = current.pendingBaseStatus ?? "CANCELLED";
    const expectedUpdatedAt = new Date(input.updatedAt);
    const updated = await tx.pmSchedule.updateMany({
      where: { id, status: "PENDING_APPROVAL", updatedAt: expectedUpdatedAt },
      data: {
        status: targetStatus,
        pendingChange: Prisma.DbNull,
        pendingReason: null,
        pendingRequestedById: null,
        pendingRequestedAt: null,
        pendingBaseStatus: null,
        pendingRequiresChief: false,
        pendingRequiresBm: false,
        pendingChiefApprovedById: null,
        pendingChiefApprovedAt: null,
        pendingBmApprovedById: null,
        pendingBmApprovedAt: null,
        updatedById: actor.userId,
      },
    });
    if (updated.count === 0) return fail("STALE", "Jadwal telah diperbarui. Muat ulang data.");
    await tx.pmScheduleLog.create({
      data: {
        scheduleId: id,
        action: "REJECT",
        fromStatus: "PENDING_APPROVAL",
        toStatus: targetStatus,
        fromDate: current.nextDue,
        toDate: current.nextDue,
        reason: input.reason,
        metadata: { role: actor.role, rejectedChange: current.pendingChange ?? null },
        actorId: actor.userId,
      },
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "PM_SCHEDULE_REJECT",
        module: "pm",
        entityType: "pm_schedules",
        entityId: id,
        oldValues: { status: current.status },
        newValues: { status: targetStatus, rejectedChange: current.pendingChange ?? null },
        reason: input.reason,
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, id };
  });
  if (!result.ok) return result;
  return getSchedule(actor, id);
}

// ---------------------------------------------------------------------------
// Auto-generate due Work Orders
// ---------------------------------------------------------------------------

function taskDescription(item: {
  title: string;
  instructions: string | null;
  itemType: string;
  unit: string | null;
  minValue: Prisma.Decimal | null;
  maxValue: Prisma.Decimal | null;
  expectedObservation: string | null;
  safetyInstruction: string | null;
}): string {
  const parts = [item.title];
  if (item.instructions) parts.push(item.instructions);
  if (item.itemType === "NUMERIC") {
    const range = [
      item.minValue !== null ? `min ${item.minValue.toString()}` : null,
      item.maxValue !== null ? `max ${item.maxValue.toString()}` : null,
    ]
      .filter(Boolean)
      .join(", ");
    if (range || item.unit) {
      parts.push(`Target: ${range}${item.unit ? ` ${item.unit}` : ""}`.trim());
    }
  }
  if (item.expectedObservation) parts.push(`Expected: ${item.expectedObservation}`);
  if (item.safetyInstruction) parts.push(`Safety: ${item.safetyInstruction}`);
  return parts.join("\n");
}

export type GenerateDueItem = {
  scheduleId: number;
  scheduleNumber: string;
  outcome: "GENERATED" | "SKIPPED" | "FAILED";
  woId?: number;
  reason?: string;
  previousDue?: string;
  nextDue?: string;
};

export async function generateDue(
  actor: AuthContext,
  input: { limit?: number } = {},
  meta?: Partial<AuditMeta>,
): Promise<
  PmResult<{ generated: number; skipped: number; failed: number; items: GenerateDueItem[] }>
> {
  if (!can(actor, "pm:generate")) return fail("FORBIDDEN");
  const now = new Date();
  const due = await prisma.pmSchedule.findMany({
    where: {
      AND: [pmScope(actor), { status: "ACTIVE", nextDue: { lte: now } }],
    },
    select: { id: true },
    orderBy: [{ nextDue: "asc" }, { id: "asc" }],
    take: input.limit ?? 50,
  });

  const items: GenerateDueItem[] = [];
  for (const row of due) {
    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const schedule = await tx.pmSchedule.findFirst({
          where: { AND: [pmScope(actor), { id: row.id }] },
          select: {
            id: true,
            status: true,
            nextDue: true,
            frequencyType: true,
            frequencyValue: true,
            priority: true,
            requiresShutdown: true,
            operationalImpact: true,
            assignedToId: true,
            templateId: true,
            assetId: true,
            buildingId: true,
            template: {
              select: {
                id: true,
                code: true,
                name: true,
                version: true,
                instructions: true,
                safetyInstructions: true,
                requiresShutdown: true,
                items: {
                  select: {
                    sortOrder: true,
                    title: true,
                    instructions: true,
                    itemType: true,
                    isRequired: true,
                    unit: true,
                    minValue: true,
                    maxValue: true,
                    expectedObservation: true,
                    safetyInstruction: true,
                  },
                  orderBy: { sortOrder: "asc" },
                },
              },
            },
            asset: { select: { assetName: true, status: true } },
          },
        });
        if (!schedule) {
          return {
            outcome: "SKIPPED" as const,
            reason: "NOT_FOUND",
          };
        }
        if (schedule.status !== "ACTIVE" || schedule.nextDue.getTime() > now.getTime()) {
          return { outcome: "SKIPPED" as const, reason: "NOT_DUE" };
        }
        if (schedule.asset.status !== "ACTIVE") {
          return { outcome: "SKIPPED" as const, reason: "ASSET_NOT_ACTIVE" };
        }
        const dueDate = schedule.nextDue;
        const nextDue = addFrequency(dueDate, schedule.frequencyType, schedule.frequencyValue);
        const versionLabel = `${schedule.template.code} v${schedule.template.version}`;
        const title = `${schedule.template.name} - ${schedule.asset.assetName}`.slice(0, 160);
        const descriptionParts = [
          `PM ${scheduleNumber(schedule.id)} · ${versionLabel}`,
          `Due: ${dueDate.toISOString()}`,
        ];
        if (schedule.template.instructions) descriptionParts.push(schedule.template.instructions);
        if (schedule.template.safetyInstructions) {
          descriptionParts.push(`Safety: ${schedule.template.safetyInstructions}`);
        }
        const existingWo = await tx.workOrder.findFirst({
          where: { pmScheduleId: schedule.id, pmDueDate: dueDate },
          select: { id: true },
        });
        if (existingWo) {
          const advanced = await tx.pmSchedule.updateMany({
            where: { id: schedule.id, status: "ACTIVE", nextDue: dueDate },
            data: { nextDue, lastGeneratedAt: now, updatedById: actor.userId },
          });
          if (advanced.count === 0) throw new TxAbort(fail("STALE", "Jadwal berubah saat generate"));
          await tx.pmScheduleLog.create({
            data: {
              scheduleId: schedule.id,
              action: "GENERATE_SKIP_DUPLICATE",
              fromStatus: "ACTIVE",
              toStatus: "ACTIVE",
              fromDate: dueDate,
              toDate: nextDue,
              reason: "WO untuk window ini sudah ada",
              actorId: actor.userId,
            },
          });
          return {
            outcome: "SKIPPED" as const,
            reason: "DUPLICATE_PM_WINDOW",
            previousDue: dueDate.toISOString(),
            nextDue: nextDue.toISOString(),
          };
        }
        const woResult = await createWoFromPmTx(
          tx,
          actor,
          {
            assetId: schedule.assetId,
            buildingId: schedule.buildingId,
            title,
            description: descriptionParts.join("\n\n"),
            priority: schedule.priority,
            requiresShutdown: schedule.requiresShutdown || schedule.template.requiresShutdown,
            dueAt: dueDate,
            estimatedCost: null,
            assigneeId: schedule.assignedToId,
            pmScheduleId: schedule.id,
            pmDueDate: dueDate,
            pmTemplateVersion: versionLabel,
            tasks: schedule.template.items.map((item) => ({
              description: taskDescription(item),
              isRequired: item.isRequired,
            })),
          },
          meta,
        );
        if (!woResult.ok) {
          if (woResult.code === "DUPLICATE_PM_WINDOW") {
            // Unique violation aborts the Postgres transaction; recover outside it.
            throw new TxAbort(fail("DUPLICATE_PM_WINDOW", "WO untuk window ini sudah ada"));
          }
          if (woResult.code === "CONFIG_ERROR") throw new TxAbort(fail("CONFIG_ERROR", woResult.message));
          return {
            outcome: "FAILED" as const,
            reason: woResult.code,
            previousDue: dueDate.toISOString(),
          };
        }
        const advanced = await tx.pmSchedule.updateMany({
          where: { id: schedule.id, status: "ACTIVE", nextDue: dueDate },
          data: {
            nextDue,
            lastGeneratedAt: now,
            updatedById: actor.userId,
          },
        });
        if (advanced.count === 0) throw new TxAbort(fail("STALE", "Jadwal berubah saat generate"));
        await tx.pmScheduleLog.create({
          data: {
            scheduleId: schedule.id,
            action: "GENERATE_WO",
            fromStatus: "ACTIVE",
            toStatus: "ACTIVE",
            fromDate: dueDate,
            toDate: nextDue,
            metadata: {
              woId: woResult.data.id,
              nextDue: nextDue.toISOString(),
              templateVersion: versionLabel,
            },
            actorId: actor.userId,
          },
        });
        await recordAudit(
          {
            actorUserId: actor.userId,
            action: "PM_GENERATE_WO",
            module: "pm",
            entityType: "pm_schedules",
            entityId: schedule.id,
            oldValues: { nextDue: dueDate.toISOString() },
            newValues: {
              nextDue: nextDue.toISOString(),
              woId: woResult.data.id,
              templateVersion: versionLabel,
            },
            ...metaFields(meta),
          },
          tx,
        );
        return {
          outcome: "GENERATED" as const,
          woId: woResult.data.id,
          previousDue: dueDate.toISOString(),
          nextDue: nextDue.toISOString(),
        };
      });
      items.push({
        scheduleId: row.id,
        scheduleNumber: scheduleNumber(row.id),
        ...outcome,
      });
    } catch (error) {
      if (error instanceof ApprovalConfigError) {
        return fail("CONFIG_ERROR", "Konfigurasi persetujuan Work Order tidak valid");
      }
      if (error instanceof TxAbort) {
        if (error.failure.code === "CONFIG_ERROR") {
          return fail("CONFIG_ERROR", error.failure.message);
        }
        if (error.failure.code === "DUPLICATE_PM_WINDOW") {
          const recovered = await prisma.$transaction(async (tx) => {
            const schedule = await tx.pmSchedule.findFirst({
              where: { AND: [pmScope(actor), { id: row.id }] },
              select: {
                id: true,
                status: true,
                nextDue: true,
                frequencyType: true,
                frequencyValue: true,
              },
            });
            if (!schedule) return { outcome: "SKIPPED" as const, reason: "NOT_FOUND" };
            if (schedule.status !== "ACTIVE" || schedule.nextDue.getTime() > now.getTime()) {
              return { outcome: "SKIPPED" as const, reason: "NOT_DUE" };
            }
            const nextDue = addFrequency(
              schedule.nextDue,
              schedule.frequencyType,
              schedule.frequencyValue,
            );
            const advanced = await tx.pmSchedule.updateMany({
              where: { id: schedule.id, status: "ACTIVE", nextDue: schedule.nextDue },
              data: { nextDue, lastGeneratedAt: now, updatedById: actor.userId },
            });
            if (advanced.count === 0) {
              return { outcome: "SKIPPED" as const, reason: "STALE" };
            }
            await tx.pmScheduleLog.create({
              data: {
                scheduleId: schedule.id,
                action: "GENERATE_SKIP_DUPLICATE",
                fromStatus: "ACTIVE",
                toStatus: "ACTIVE",
                fromDate: schedule.nextDue,
                toDate: nextDue,
                reason: "WO untuk window ini sudah ada",
                actorId: actor.userId,
              },
            });
            return {
              outcome: "SKIPPED" as const,
              reason: "DUPLICATE_PM_WINDOW",
              previousDue: schedule.nextDue.toISOString(),
              nextDue: nextDue.toISOString(),
            };
          });
          items.push({
            scheduleId: row.id,
            scheduleNumber: scheduleNumber(row.id),
            ...recovered,
          });
          continue;
        }
        items.push({
          scheduleId: row.id,
          scheduleNumber: scheduleNumber(row.id),
          outcome: "FAILED",
          reason: error.failure.code,
        });
        continue;
      }
      throw error;
    }
  }
  return {
    ok: true,
    data: {
      generated: items.filter((item) => item.outcome === "GENERATED").length,
      skipped: items.filter((item) => item.outcome === "SKIPPED").length,
      failed: items.filter((item) => item.outcome === "FAILED").length,
      items,
    },
  };
}

// ---------------------------------------------------------------------------
// Maintenance history (authoritative Work Order rows)
// ---------------------------------------------------------------------------

const historySelect = {
  id: true,
  title: true,
  status: true,
  priority: true,
  dueAt: true,
  pmScheduleId: true,
  pmDueDate: true,
  pmTemplateVersion: true,
  startedAt: true,
  doneAt: true,
  verifiedAt: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
  asset: { select: { id: true, assetCode: true, assetName: true } },
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  assignee: { select: { id: true, name: true } },
  pmSchedule: {
    select: {
      id: true,
      template: { select: { code: true, name: true, maintenanceType: true, version: true } },
    },
  },
} as const;

export type PmHistoryRow = {
  id: number;
  woNumber: string;
  title: string;
  status: string;
  priority: string;
  dueAt: string | null;
  pmScheduleId: number;
  scheduleNumber: string;
  pmDueDate: string | null;
  pmTemplateVersion: string | null;
  startedAt: string | null;
  doneAt: string | null;
  verifiedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  asset: { id: number; code: string; name: string };
  building: { id: number; code: string; name: string };
  assignee: { id: number; name: string } | null;
  template: {
    code: string;
    name: string;
    maintenanceType: PmMaintenanceType;
    version: number;
  } | null;
};

export async function listMaintenanceHistory(
  actor: AuthContext,
  filters: PmHistoryListFilters,
): Promise<PmResult<{ rows: PmHistoryRow[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "pm:read")) return fail("FORBIDDEN");
  const and: Prisma.WorkOrderWhereInput[] = [
    { pmScheduleId: { not: null } },
    { pmSchedule: { is: pmScope(actor) } },
  ];
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.assetId !== undefined) and.push({ assetId: filters.assetId });
  if (filters.technicianId !== undefined) and.push({ assigneeId: filters.technicianId });
  if (filters.maintenanceType) {
    and.push({ pmSchedule: { is: { template: { maintenanceType: filters.maintenanceType } } } });
  }
  if (filters.status) {
    if (
      ["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_PART", "DONE", "VERIFIED", "CLOSED", "CANCELLED"].includes(
        filters.status,
      )
    ) {
      and.push({ status: filters.status as Prisma.EnumWoStatusFilter["equals"] });
    } else {
      return fail("INVALID_INPUT", "status tidak valid");
    }
  }
  if (filters.from) and.push({ pmDueDate: { gte: jakartaStart(filters.from) } });
  if (filters.to) and.push({ pmDueDate: { lt: jakartaEndExclusive(filters.to) } });
  if (filters.q) {
    const q = filters.q;
    const or: Prisma.WorkOrderWhereInput[] = [
      { title: { contains: q, mode: "insensitive" } },
      { asset: { assetCode: { contains: q, mode: "insensitive" } } },
      { asset: { assetName: { contains: q, mode: "insensitive" } } },
      { pmSchedule: { template: { name: { contains: q, mode: "insensitive" } } } },
    ];
    const match = /^(?:WO-?)?(\d+)$/i.exec(q);
    if (match) {
      const numeric = Number.parseInt(match[1], 10);
      if (numeric > 0) or.push({ id: numeric });
    }
    and.push({ OR: or });
  }
  const where: Prisma.WorkOrderWhereInput = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.workOrder.count({ where }),
    prisma.workOrder.findMany({
      where,
      select: historySelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: {
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      rows: rows.map((row) => ({
        id: row.id,
        woNumber: `WO-${String(row.id).padStart(6, "0")}`,
        title: row.title,
        status: row.status,
        priority: row.priority,
        dueAt: iso(row.dueAt),
        pmScheduleId: row.pmScheduleId!,
        scheduleNumber: scheduleNumber(row.pmScheduleId!),
        pmDueDate: iso(row.pmDueDate),
        pmTemplateVersion: row.pmTemplateVersion,
        startedAt: iso(row.startedAt),
        doneAt: iso(row.doneAt),
        verifiedAt: iso(row.verifiedAt),
        closedAt: iso(row.closedAt),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        asset: {
          id: row.asset.id,
          code: row.asset.assetCode,
          name: row.asset.assetName,
        },
        building: {
          id: row.building.id,
          code: row.building.buildingCode,
          name: row.building.buildingName,
        },
        assignee: row.assignee,
        template: row.pmSchedule
          ? {
              code: row.pmSchedule.template.code,
              name: row.pmSchedule.template.name,
              maintenanceType: row.pmSchedule.template.maintenanceType,
              version: row.pmSchedule.template.version,
            }
          : null,
      })),
    },
  };
}
