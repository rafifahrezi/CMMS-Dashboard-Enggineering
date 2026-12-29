import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import { recordAudit } from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import type { AuthContext } from "@/lib/types/auth";
import {
  canAccessInventoryBuilding,
  inventoryBalancesScope,
  inventoryMovementsScope,
} from "@/lib/inventory/scope";
import {
  INVENTORY_REASON_MIN,
  inventoryId,
  jakartaEndExclusive,
  jakartaStart,
  stockStatus,
} from "@/lib/inventory/rules";
import type {
  AdjustmentListFilters,
  BalanceListFilters,
  InventoryReportFilters,
  MovementListFilters,
  PartListFilters,
  PurchaseRequestListFilters,
  StockCountListFilters,
} from "@/lib/inventory/schemas";

export type InventoryErrorCode =
  | "FORBIDDEN"
  | "SELF_APPROVAL"
  | "WRONG_APPROVER_ROLE"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "DUPLICATE_CODE"
  | "INSUFFICIENT_STOCK"
  | "PART_INACTIVE"
  | "INVALID_STATE"
  | "STALE"
  | "APPROVAL_NOT_PENDING"
  | "IDEMPOTENCY_CONFLICT"
  | "CONFIG_ERROR";

export type InventoryFailure = {
  ok: false;
  code: InventoryErrorCode;
  message?: string;
  details?: Record<string, unknown>;
};

export type InventoryResult<T> = { ok: true; data: T } | InventoryFailure;

const ERROR_STATUS: Record<InventoryErrorCode, number> = {
  FORBIDDEN: 403,
  SELF_APPROVAL: 403,
  WRONG_APPROVER_ROLE: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 422,
  DUPLICATE_CODE: 409,
  INSUFFICIENT_STOCK: 409,
  PART_INACTIVE: 409,
  INVALID_STATE: 409,
  STALE: 409,
  APPROVAL_NOT_PENDING: 409,
  IDEMPOTENCY_CONFLICT: 409,
  CONFIG_ERROR: 500,
};

export function inventoryErrorResponse(result: InventoryFailure): Response {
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

export const invErrorResponse = inventoryErrorResponse;

function fail(
  code: InventoryErrorCode,
  message?: string,
  details?: Record<string, unknown>,
): InventoryFailure {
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

function toDecimalOrNull(value: string | null | undefined): Prisma.Decimal | null {
  if (value === null || value === undefined) return null;
  return new Prisma.Decimal(value);
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === code
  );
}

class InvTxAbort extends Error {
  failure: InventoryFailure;
  constructor(failure: InventoryFailure) {
    super("INV_TX_ABORT");
    this.failure = failure;
  }
}

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

function parseDateOrNow(value: string | null | undefined): Date {
  if (!value) return new Date();
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

// ---------------------------------------------------------------------------
// Selects / mappers
// ---------------------------------------------------------------------------

const partBaseSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  category: true,
  itemType: true,
  unit: true,
  brand: true,
  partNumber: true,
  minStock: true,
  maxStock: true,
  reorderPoint: true,
  defaultBuildingId: true,
  storageLocation: true,
  unitCost: true,
  isActive: true,
  barcode: true,
  createdById: true,
  updatedById: true,
  createdAt: true,
  updatedAt: true,
  defaultBuilding: { select: { id: true, buildingCode: true, buildingName: true } },
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
  equipmentTypes: {
    select: {
      equipmentType: {
        select: { id: true, equipmentTypeCode: true, equipmentTypeName: true, equipmentFamily: true },
      },
    },
  },
  _count: { select: { balances: true, movements: true } },
} as const;

type PartBaseRow = Prisma.SparePartGetPayload<{ select: typeof partBaseSelect }>;

type PartBalanceRow = { qty: number; reservedQty: number; buildingId: number };

function mapPartRow(
  row: PartBaseRow,
  balances: PartBalanceRow[],
  scopeHasBalances: boolean,
) {
  const totalStock = balances.reduce((sum, balance) => sum + balance.qty, 0);
  const reservedQty = balances.reduce((sum, balance) => sum + balance.reservedQty, 0);
  const status = stockStatus(totalStock, row.minStock);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    category: row.category,
    itemType: row.itemType,
    unit: row.unit,
    brand: row.brand,
    partNumber: row.partNumber,
    minStock: row.minStock,
    maxStock: row.maxStock,
    reorderPoint: row.reorderPoint,
    defaultBuildingId: row.defaultBuildingId,
    defaultBuilding: row.defaultBuilding
      ? {
          id: row.defaultBuilding.id,
          code: row.defaultBuilding.buildingCode,
          name: row.defaultBuilding.buildingName,
        }
      : null,
    storageLocation: row.storageLocation,
    unitCost: decimalStr(row.unitCost),
    isActive: row.isActive,
    barcode: row.barcode,
    createdById: row.createdById,
    updatedById: row.updatedById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    equipmentTypes: row.equipmentTypes.map((link) => ({
      id: link.equipmentType.id,
      code: link.equipmentType.equipmentTypeCode,
      name: link.equipmentType.equipmentTypeName,
      family: link.equipmentType.equipmentFamily,
    })),
    totalStock,
    reservedQty,
    availableStock: totalStock - reservedQty,
    stockStatus: status,
    balanceCount: scopeHasBalances ? balances.length : row._count.balances,
    movementCount: row._count.movements,
    balances: balances.map((balance) => ({
      buildingId: balance.buildingId,
      qty: balance.qty,
      reservedQty: balance.reservedQty,
      availableQty: balance.qty - balance.reservedQty,
    })),
  };
}

export type PartDto = ReturnType<typeof mapPartRow>;

const partDetailSelect = {
  ...partBaseSelect,
  balances: {
    select: { buildingId: true, qty: true, reservedQty: true },
    orderBy: { buildingId: "asc" as const },
  },
} as const;

type PartDetailRow = Prisma.SparePartGetPayload<{ select: typeof partDetailSelect }>;

function mapPartDetailRow(row: PartDetailRow, allowedBuildings: number[] | null) {
  const balances = row.balances.filter(
    (balance) => allowedBuildings === null || allowedBuildings.includes(balance.buildingId),
  );
  return mapPartRow(row, balances, true);
}

export type PartDetailBaseDto = ReturnType<typeof mapPartDetailRow>;

export type PartDetailDto = PartDetailBaseDto & {
  recentMovements: MovementDto[];
  purchaseRequests: Array<{
    id: number;
    qty: number;
    unitCost: string | null;
    request: {
      id: number;
      status: string;
      createdAt: string;
      building: { id: number; code: string; name: string };
    };
  }>;
};

const movementSelect = {
  id: true,
  partId: true,
  buildingId: true,
  type: true,
  status: true,
  qty: true,
  reason: true,
  notes: true,
  refType: true,
  refId: true,
  referenceNumber: true,
  supplier: true,
  sourceLocation: true,
  destinationLocation: true,
  occurredAt: true,
  idempotencyKey: true,
  createdById: true,
  approvedById: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
  part: { select: { id: true, code: true, name: true, unit: true, category: true } },
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  createdBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  adjustment: { select: { id: true, status: true, reason: true } },
} as const;

type MovementRow = Prisma.StockMovementGetPayload<{ select: typeof movementSelect }>;

function mapMovementRow(row: MovementRow) {
  return {
    id: row.id,
    referenceNumber:
      row.referenceNumber ??
      `${row.type === "IN" ? "RCV" : row.type === "OUT" ? "OUT" : "ADJ"}-${String(row.id).padStart(6, "0")}`,
    partId: row.partId,
    buildingId: row.buildingId,
    type: row.type,
    typeLabel: row.type,
    status: row.status,
    qty: row.qty,
    quantity: Math.abs(row.qty),
    direction: row.qty > 0 ? "IN" : "OUT",
    reason: row.reason,
    notes: row.notes,
    refType: row.refType,
    refId: row.refId,
    supplier: row.supplier,
    sourceLocation: row.sourceLocation,
    destinationLocation: row.destinationLocation,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdById: row.createdById,
    approvedById: row.approvedById,
    approvedAt: iso(row.approvedAt),
    part: {
      id: row.part.id,
      code: row.part.code,
      name: row.part.name,
      unit: row.part.unit,
      category: row.part.category,
    },
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    createdBy: row.createdBy,
    approvedBy: row.approvedBy,
    adjustment: row.adjustment,
  };
}

export type MovementDto = ReturnType<typeof mapMovementRow>;

function balanceDto(row: {
  id: number;
  partId: number;
  buildingId: number;
  qty: number;
  reservedQty: number;
  updatedAt: Date;
  part: { id: number; code: string; name: string; unit: string; category: string | null; itemType: string; minStock: number; isActive: boolean };
  building: { id: number; buildingCode: string; buildingName: string };
}) {
  const status = stockStatus(row.qty, row.part.minStock);
  return {
    id: row.id,
    partId: row.partId,
    buildingId: row.buildingId,
    qty: row.qty,
    onHand: row.qty,
    reservedQty: row.reservedQty,
    availableQty: row.qty - row.reservedQty,
    minStock: row.part.minStock,
    status,
    updatedAt: row.updatedAt.toISOString(),
    part: {
      id: row.part.id,
      code: row.part.code,
      name: row.part.name,
      unit: row.part.unit,
      category: row.part.category,
      itemType: row.part.itemType,
      minStock: row.part.minStock,
      isActive: row.part.isActive,
    },
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
  };
}

export type BalanceDto = ReturnType<typeof balanceDto>;

const adjustmentSelect = {
  id: true,
  partId: true,
  buildingId: true,
  previousQty: true,
  adjustmentQty: true,
  newQty: true,
  reason: true,
  notes: true,
  status: true,
  requestedById: true,
  approvedById: true,
  approvedAt: true,
  decisionNote: true,
  movementId: true,
  createdAt: true,
  updatedAt: true,
  part: { select: { id: true, code: true, name: true, unit: true } },
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  requestedBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
} as const;

type AdjustmentRow = Prisma.StockAdjustmentGetPayload<{ select: typeof adjustmentSelect }>;

function mapAdjustmentRow(row: AdjustmentRow) {
  return {
    id: row.id,
    referenceNumber: inventoryId("ADJ", row.id),
    partId: row.partId,
    buildingId: row.buildingId,
    previousQty: row.previousQty,
    adjustmentQty: row.adjustmentQty,
    newQty: row.newQty,
    reason: row.reason,
    notes: row.notes,
    status: row.status,
    requestedById: row.requestedById,
    approvedById: row.approvedById,
    approvedAt: iso(row.approvedAt),
    decisionNote: row.decisionNote,
    movementId: row.movementId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    part: row.part,
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    requestedBy: row.requestedBy,
    approvedBy: row.approvedBy,
  };
}

export type AdjustmentDto = ReturnType<typeof mapAdjustmentRow>;

const stockCountSelect = {
  id: true,
  buildingId: true,
  status: true,
  requestedById: true,
  approvedById: true,
  approvedAt: true,
  decisionNote: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  requestedBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  items: {
    select: {
      id: true,
      partId: true,
      systemQty: true,
      countedQty: true,
      varianceQty: true,
      notes: true,
      part: { select: { id: true, code: true, name: true, unit: true } },
    },
    orderBy: { id: "asc" as const },
  },
} as const;

type StockCountRow = Prisma.StockCountGetPayload<{ select: typeof stockCountSelect }>;

function mapStockCountRow(row: StockCountRow) {
  return {
    id: row.id,
    countNumber: inventoryId("OPN", row.id),
    buildingId: row.buildingId,
    status: row.status,
    requestedById: row.requestedById,
    approvedById: row.approvedById,
    approvedAt: iso(row.approvedAt),
    decisionNote: row.decisionNote,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    requestedBy: row.requestedBy,
    approvedBy: row.approvedBy,
    items: row.items,
  };
}

export type StockCountDto = ReturnType<typeof mapStockCountRow>;

const prSelect = {
  id: true,
  buildingId: true,
  status: true,
  requestedById: true,
  neededBy: true,
  notes: true,
  requiredRole: true,
  totalEstimatedCost: true,
  approvedById: true,
  approvedAt: true,
  decisionNote: true,
  createdAt: true,
  updatedAt: true,
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  requestedBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
  items: {
    select: {
      id: true,
      partId: true,
      qty: true,
      unitCost: true,
      notes: true,
      part: { select: { id: true, code: true, name: true, unit: true } },
    },
    orderBy: { id: "asc" as const },
  },
} as const;

type PrRow = Prisma.PurchaseRequestGetPayload<{ select: typeof prSelect }>;

function mapPrRow(row: PrRow) {
  return {
    id: row.id,
    requestNumber: inventoryId("PR", row.id),
    buildingId: row.buildingId,
    status: row.status,
    requestedById: row.requestedById,
    neededBy: iso(row.neededBy),
    notes: row.notes,
    requiredRole: row.requiredRole,
    totalEstimatedCost: decimalStr(row.totalEstimatedCost),
    approvedById: row.approvedById,
    approvedAt: iso(row.approvedAt),
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    building: {
      id: row.building.id,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    requestedBy: row.requestedBy,
    approvedBy: row.approvedBy,
    items: row.items.map((item) => ({
      id: item.id,
      partId: item.partId,
      qty: item.qty,
      unitCost: decimalStr(item.unitCost),
      notes: item.notes,
      part: item.part,
    })),
  };
}

export type PurchaseRequestDto = ReturnType<typeof mapPrRow>;

function allowedBuildingIds(actor: AuthContext): number[] | null {
  return actor.globalBuildingScope ? null : [...actor.buildingIds];
}

function scopedBuildingWhere(actor: AuthContext): { buildingId?: { in: number[] } } {
  if (actor.globalBuildingScope) return {};
  return { buildingId: { in: [...actor.buildingIds] } };
}

function partBalanceFilter(actor: AuthContext, requestedBuildingId?: number) {
  if (requestedBuildingId !== undefined) {
    return { buildingId: requestedBuildingId };
  }
  if (actor.globalBuildingScope) return {};
  return { buildingId: { in: [...actor.buildingIds] } };
}

async function fetchPartDetail(
  db: Db,
  actor: AuthContext,
  id: number,
): Promise<PartDetailBaseDto | null> {
  const row = await db.sparePart.findUnique({ where: { id }, select: partDetailSelect });
  if (!row) return null;
  return mapPartDetailRow(row, allowedBuildingIds(actor));
}

// ---------------------------------------------------------------------------
// Low-level atomic stock helpers (always called inside a transaction)
// ---------------------------------------------------------------------------

type LockedBalance = { qty: number; reserved_qty: number };

async function incrementBalanceTx(
  tx: Tx,
  partId: number,
  buildingId: number,
  qty: number,
): Promise<LockedBalance> {
  const rows = await tx.$queryRaw<LockedBalance[]>`
    INSERT INTO "stock_balances" ("part_id", "building_id", "qty", "reserved_qty", "updated_at")
    VALUES (${partId}, ${buildingId}, ${qty}, 0, CURRENT_TIMESTAMP)
    ON CONFLICT ("part_id", "building_id")
    DO UPDATE SET
      "qty" = "stock_balances"."qty" + EXCLUDED."qty",
      "updated_at" = CURRENT_TIMESTAMP
    RETURNING "qty", "reserved_qty"
  `;
  const row = rows[0];
  return { qty: Number(row.qty), reserved_qty: Number(row.reserved_qty) };
}

async function decrementBalanceTx(
  tx: Tx,
  partId: number,
  buildingId: number,
  qty: number,
): Promise<LockedBalance | null> {
  const rows = await tx.$queryRaw<LockedBalance[]>`
    UPDATE "stock_balances"
    SET "qty" = "qty" - ${qty}, "updated_at" = CURRENT_TIMESTAMP
    WHERE "part_id" = ${partId}
      AND "building_id" = ${buildingId}
      AND "qty" >= ${qty}
    RETURNING "qty", "reserved_qty"
  `;
  if (rows.length === 0) return null;
  return { qty: Number(rows[0].qty), reserved_qty: Number(rows[0].reserved_qty) };
}

async function adjustBalanceTx(
  tx: Tx,
  partId: number,
  buildingId: number,
  delta: number,
): Promise<{ ok: true; qty: number } | { ok: false }> {
  if (delta > 0) {
    const balance = await incrementBalanceTx(tx, partId, buildingId, delta);
    return { ok: true, qty: balance.qty };
  }
  if (delta < 0) {
    const balance = await decrementBalanceTx(tx, partId, buildingId, Math.abs(delta));
    if (!balance) return { ok: false };
    return { ok: true, qty: balance.qty };
  }
  const current = await tx.stockBalance.findUnique({
    where: { partId_buildingId: { partId, buildingId } },
    select: { qty: true },
  });
  return { ok: true, qty: current?.qty ?? 0 };
}

async function lockBalanceTx(
  tx: Tx,
  partId: number,
  buildingId: number,
): Promise<{ qty: number } | null> {
  const rows = await tx.$queryRaw<{ qty: number }[]>`
    SELECT "qty" FROM "stock_balances"
    WHERE "part_id" = ${partId} AND "building_id" = ${buildingId}
    FOR UPDATE
  `;
  if (rows.length === 0) return null;
  return { qty: Number(rows[0].qty) };
}

export type ConsumeStockInput = {
  partId: number;
  buildingId: number;
  qty: number;
  userId: number;
  refType: string;
  refId: string;
  referenceNumber?: string | null;
  reason?: string | null;
  notes?: string | null;
  occurredAt?: Date;
  idempotencyKey?: string | null;
};

/**
 * Atomically consumes stock (OUT) inside a caller-owned transaction.
 * Returns a failure result (without mutating when stock is insufficient);
 * callers must abort their transaction on failure.
 */
export async function consumeStockTx(
  tx: Tx,
  input: ConsumeStockInput,
): Promise<InventoryResult<{ movementId: number; balanceQty: number }>> {
  if (!Number.isInteger(input.qty) || input.qty <= 0) {
    return fail("INVALID_INPUT", "qty harus bilangan bulat positif");
  }
  const balance = await decrementBalanceTx(tx, input.partId, input.buildingId, input.qty);
  if (!balance) {
    return fail("INSUFFICIENT_STOCK", "Stok tidak mencukupi", {
      partId: input.partId,
      buildingId: input.buildingId,
      requestedQty: input.qty,
    });
  }
  const movement = await tx.stockMovement.create({
    data: {
      partId: input.partId,
      buildingId: input.buildingId,
      type: "OUT",
      status: "POSTED",
      qty: -input.qty,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
      refType: input.refType,
      refId: input.refId,
      referenceNumber: input.referenceNumber ?? null,
      occurredAt: input.occurredAt ?? new Date(),
      idempotencyKey: input.idempotencyKey ?? null,
      createdById: input.userId,
    },
    select: { id: true },
  });
  return { ok: true, data: { movementId: movement.id, balanceQty: balance.qty } };
}

export const consumeStock = consumeStockTx;

export async function returnStockTx(
  tx: Tx,
  input: ConsumeStockInput,
): Promise<InventoryResult<{ movementId: number; balanceQty: number }>> {
  if (!Number.isInteger(input.qty) || input.qty <= 0) {
    return fail("INVALID_INPUT", "qty harus bilangan bulat positif");
  }
  const balance = await incrementBalanceTx(tx, input.partId, input.buildingId, input.qty);
  const movement = await tx.stockMovement.create({
    data: {
      partId: input.partId,
      buildingId: input.buildingId,
      type: "IN",
      status: "POSTED",
      qty: input.qty,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
      refType: input.refType,
      refId: input.refId,
      referenceNumber: input.referenceNumber ?? null,
      occurredAt: input.occurredAt ?? new Date(),
      idempotencyKey: input.idempotencyKey ?? null,
      createdById: input.userId,
    },
    select: { id: true },
  });
  return { ok: true, data: { movementId: movement.id, balanceQty: balance.qty } };
}

// ---------------------------------------------------------------------------
// Part master
// ---------------------------------------------------------------------------

export async function listParts(
  actor: AuthContext,
  filters: PartListFilters,
): Promise<InventoryResult<{ rows: PartDto[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.SparePartWhereInput[] = [];
  if (filters.q) {
    and.push({
      OR: [
        { code: { contains: filters.q, mode: "insensitive" } },
        { name: { contains: filters.q, mode: "insensitive" } },
        { brand: { contains: filters.q, mode: "insensitive" } },
        { partNumber: { contains: filters.q, mode: "insensitive" } },
        { barcode: { contains: filters.q, mode: "insensitive" } },
        { category: { contains: filters.q, mode: "insensitive" } },
      ],
    });
  }
  if (filters.category) {
    and.push({ category: { equals: filters.category, mode: "insensitive" } });
  }
  if (filters.itemType) and.push({ itemType: filters.itemType });
  if (filters.active !== undefined) and.push({ isActive: filters.active });
  if (filters.equipmentTypeId !== undefined) {
    and.push({ equipmentTypes: { some: { equipmentTypeId: filters.equipmentTypeId } } });
  }
  if (filters.buildingId !== undefined) {
    and.push({
      OR: [
        { balances: { some: { buildingId: filters.buildingId } } },
        { defaultBuildingId: filters.buildingId },
      ],
    });
  }
  const where: Prisma.SparePartWhereInput = and.length ? { AND: and } : {};
  const order = filters.order === "asc" ? "asc" : "desc";
  const orderBy: Prisma.SparePartOrderByWithRelationInput[] = [
    filters.sort === "name"
      ? { name: order }
      : filters.sort === "category"
        ? { category: order }
        : filters.sort === "updatedAt"
          ? { updatedAt: order }
          : filters.sort === "createdAt"
            ? { createdAt: order }
            : { code: order },
    { id: order },
  ];
  const balanceWhere = partBalanceFilter(actor, filters.buildingId);

  if (filters.stockStatus) {
    const all = await prisma.sparePart.findMany({
      where,
      orderBy,
      select: {
        ...partBaseSelect,
        balances: { where: balanceWhere, select: { buildingId: true, qty: true, reservedQty: true } },
      },
    });
    const mapped = all
      .map((row) => mapPartRow(row, row.balances, true))
      .filter((row) => row.stockStatus === filters.stockStatus);
    const total = mapped.length;
    const start = (filters.page - 1) * filters.pageSize;
    return {
      ok: true,
      data: {
        rows: mapped.slice(start, start + filters.pageSize),
        total,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    };
  }

  const [total, rows] = await Promise.all([
    prisma.sparePart.count({ where }),
    prisma.sparePart.findMany({
      where,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        ...partBaseSelect,
        balances: { where: balanceWhere, select: { buildingId: true, qty: true, reservedQty: true } },
      },
    }),
  ]);
  return {
    ok: true,
    data: {
      rows: rows.map((row) => mapPartRow(row, row.balances, true)),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

export async function getPart(actor: AuthContext, id: number): Promise<InventoryResult<PartDetailDto>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  const detail = await fetchPartDetail(prisma, actor, id);
  if (!detail) return fail("NOT_FOUND", "Part tidak ditemukan");
  const recentMovements = await prisma.stockMovement.findMany({
    where: { partId: id, ...inventoryMovementsScope(actor) },
    select: movementSelect,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: 20,
  });
  const canReadPr = can(actor, "inv:pr-read");
  const purchaseItems = canReadPr
    ? await prisma.purchaseRequestItem.findMany({
        where: { partId: id, request: { ...scopedBuildingWhere(actor) } },
        select: {
          id: true,
          qty: true,
          unitCost: true,
          request: {
            select: {
              id: true,
              status: true,
              buildingId: true,
              createdAt: true,
              building: { select: { id: true, buildingCode: true, buildingName: true } },
            },
          },
        },
        orderBy: { id: "desc" },
        take: 20,
      })
    : [];
  return {
    ok: true,
    data: {
      ...detail,
      recentMovements: recentMovements.map(mapMovementRow),
      purchaseRequests: purchaseItems.map((item) => ({
        id: item.id,
        qty: item.qty,
        unitCost: decimalStr(item.unitCost),
        request: {
          id: item.request.id,
          status: item.request.status,
          createdAt: item.request.createdAt.toISOString(),
          building: {
            id: item.request.building.id,
            code: item.request.building.buildingCode,
            name: item.request.building.buildingName,
          },
        },
      })),
    },
  };
}

export async function createPart(
  actor: AuthContext,
  input: Prisma.SparePartUncheckedCreateInput extends never ? never : {
    code: string;
    name: string;
    description?: string | null;
    category?: string | null;
    itemType: "SPARE_PART" | "CONSUMABLE" | "TOOL" | "MATERIAL" | "OTHER";
    unit: string;
    brand?: string | null;
    partNumber?: string | null;
    minStock?: number;
    maxStock?: number | null;
    reorderPoint?: number | null;
    defaultBuildingId?: number | null;
    storageLocation?: string | null;
    unitCost?: string | null;
    barcode?: string | null;
    equipmentTypeIds?: number[];
  },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<PartDetailBaseDto>> {
  if (!can(actor, "inv:part-manage")) return fail("FORBIDDEN");
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (input.defaultBuildingId != null) {
        const building = await tx.building.findUnique({
          where: { id: input.defaultBuildingId },
          select: { id: true },
        });
        if (!building || !canAccessInventoryBuilding(actor, input.defaultBuildingId)) {
          return fail("NOT_FOUND", "Gedung tidak ditemukan");
        }
      }
      const equipmentTypeIds = [...new Set(input.equipmentTypeIds ?? [])];
      if (equipmentTypeIds.length > 0) {
        const count = await tx.equipmentType.count({
          where: { id: { in: equipmentTypeIds } },
        });
        if (count !== equipmentTypeIds.length) {
          return fail("INVALID_INPUT", "Equipment type tidak valid", { field: "equipmentTypeIds" });
        }
      }
      const created = await tx.sparePart.create({
        data: {
          code: input.code,
          name: input.name,
          description: input.description ?? null,
          category: input.category ?? null,
          itemType: input.itemType,
          unit: input.unit,
          brand: input.brand ?? null,
          partNumber: input.partNumber ?? null,
          minStock: input.minStock ?? 0,
          maxStock: input.maxStock ?? null,
          reorderPoint: input.reorderPoint ?? null,
          defaultBuildingId: input.defaultBuildingId ?? null,
          storageLocation: input.storageLocation ?? null,
          unitCost: toDecimalOrNull(input.unitCost),
          barcode: input.barcode ?? null,
          createdById: actor.userId,
          updatedById: actor.userId,
          ...(equipmentTypeIds.length > 0
            ? {
                equipmentTypes: {
                  create: equipmentTypeIds.map((equipmentTypeId) => ({ equipmentTypeId })),
                },
              }
            : {}),
        },
        select: { id: true },
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "INV_PART_CREATE",
          module: "inventory",
          entityType: "spare_parts",
          entityId: created.id,
          newValues: {
            code: input.code,
            name: input.name,
            unit: input.unit,
            minStock: input.minStock ?? 0,
            itemType: input.itemType,
            equipmentTypeIds,
          },
          ...metaFields(meta),
        },
        tx,
      );
      const detail = await fetchPartDetail(tx, actor, created.id);
      if (!detail) return fail("NOT_FOUND", "Part tidak ditemukan");
      return { ok: true as const, data: detail };
    });
    return result;
  } catch (error) {
    if (isPrismaError(error, "P2002")) {
      return fail("DUPLICATE_CODE", "Kode atau barcode part sudah digunakan");
    }
    throw error;
  }
}

export async function updatePart(
  actor: AuthContext,
  id: number,
  input: {
    name?: string;
    description?: string | null;
    category?: string | null;
    itemType?: "SPARE_PART" | "CONSUMABLE" | "TOOL" | "MATERIAL" | "OTHER";
    unit?: string;
    brand?: string | null;
    partNumber?: string | null;
    minStock?: number;
    maxStock?: number | null;
    reorderPoint?: number | null;
    defaultBuildingId?: number | null;
    storageLocation?: string | null;
    unitCost?: string | null;
    barcode?: string | null;
    isActive?: boolean;
    equipmentTypeIds?: number[];
    updatedAt?: string;
  },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<PartDetailBaseDto>> {
  if (!can(actor, "inv:part-manage")) return fail("FORBIDDEN");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.sparePart.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          category: true,
          itemType: true,
          unit: true,
          brand: true,
          partNumber: true,
          minStock: true,
          maxStock: true,
          reorderPoint: true,
          defaultBuildingId: true,
          storageLocation: true,
          unitCost: true,
          barcode: true,
          isActive: true,
          updatedAt: true,
        },
      });
      if (!existing) return fail("NOT_FOUND", "Part tidak ditemukan");
      if (input.updatedAt !== undefined) {
        const supplied = new Date(input.updatedAt);
        if (supplied.getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Part telah diperbarui. Muat ulang sebelum melanjutkan.");
        }
      }
      if (input.defaultBuildingId !== undefined && input.defaultBuildingId !== null) {
        const building = await tx.building.findUnique({
          where: { id: input.defaultBuildingId },
          select: { id: true },
        });
        if (!building || !canAccessInventoryBuilding(actor, input.defaultBuildingId)) {
          return fail("NOT_FOUND", "Gedung tidak ditemukan");
        }
      }
      if (input.equipmentTypeIds !== undefined) {
        const ids = [...new Set(input.equipmentTypeIds)];
        if (ids.length > 0) {
          const count = await tx.equipmentType.count({ where: { id: { in: ids } } });
          if (count !== ids.length) {
            return fail("INVALID_INPUT", "Equipment type tidak valid", { field: "equipmentTypeIds" });
          }
        }
      }
      const nextMin = input.minStock ?? existing.minStock;
      const nextMax = input.maxStock === undefined ? existing.maxStock : input.maxStock;
      if (nextMax !== null && nextMax !== undefined && nextMax < nextMin) {
        return fail("INVALID_INPUT", "maxStock tidak boleh lebih kecil dari minStock", {
          field: "maxStock",
        });
      }
      const data: Prisma.SparePartUncheckedUpdateInput = {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.itemType !== undefined ? { itemType: input.itemType } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.brand !== undefined ? { brand: input.brand } : {}),
        ...(input.partNumber !== undefined ? { partNumber: input.partNumber } : {}),
        ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
        ...(input.maxStock !== undefined ? { maxStock: input.maxStock } : {}),
        ...(input.reorderPoint !== undefined ? { reorderPoint: input.reorderPoint } : {}),
        ...(input.defaultBuildingId !== undefined
          ? { defaultBuildingId: input.defaultBuildingId }
          : {}),
        ...(input.storageLocation !== undefined ? { storageLocation: input.storageLocation } : {}),
        ...(input.unitCost !== undefined ? { unitCost: toDecimalOrNull(input.unitCost) } : {}),
        ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedById: actor.userId,
      };
      const updateResult = await tx.sparePart.updateMany({
        where: { id: existing.id, updatedAt: existing.updatedAt },
        data,
      });
      if (updateResult.count === 0) {
        return fail("STALE", "Part telah diperbarui. Muat ulang sebelum melanjutkan.");
      }
      if (input.equipmentTypeIds !== undefined) {
        await tx.partEquipmentType.deleteMany({ where: { partId: existing.id } });
        const ids = [...new Set(input.equipmentTypeIds)];
        if (ids.length > 0) {
          await tx.partEquipmentType.createMany({
            data: ids.map((equipmentTypeId) => ({ partId: existing.id, equipmentTypeId })),
            skipDuplicates: true,
          });
        }
      }
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "INV_PART_UPDATE",
          module: "inventory",
          entityType: "spare_parts",
          entityId: existing.id,
          oldValues: {
            name: existing.name,
            minStock: existing.minStock,
            isActive: existing.isActive,
            unit: existing.unit,
          },
          newValues: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.unit !== undefined ? { unit: input.unit } : {}),
          },
          ...metaFields(meta),
        },
        tx,
      );
      const detail = await fetchPartDetail(tx, actor, existing.id);
      if (!detail) return fail("NOT_FOUND", "Part tidak ditemukan");
      return { ok: true as const, data: detail };
    });
    return result;
  } catch (error) {
    if (isPrismaError(error, "P2002")) {
      return fail("DUPLICATE_CODE", "Kode atau barcode part sudah digunakan");
    }
    throw error;
  }
}

export async function deactivatePart(
  actor: AuthContext,
  id: number,
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<PartDetailBaseDto>> {
  return updatePart(actor, id, { isActive: false }, meta);
}

// ---------------------------------------------------------------------------
// Balances, low stock and dashboard
// ---------------------------------------------------------------------------

export async function listBalances(
  actor: AuthContext,
  filters: BalanceListFilters,
): Promise<InventoryResult<{ rows: BalanceDto[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.StockBalanceWhereInput[] = [inventoryBalancesScope(actor)];
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.q || filters.category) {
    and.push({
      part: {
        ...(filters.q
          ? {
              OR: [
                { code: { contains: filters.q, mode: "insensitive" } },
                { name: { contains: filters.q, mode: "insensitive" } },
                { partNumber: { contains: filters.q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.category
          ? { category: { equals: filters.category, mode: "insensitive" } }
          : {}),
      },
    });
  }
  const rows = await prisma.stockBalance.findMany({
    where: { AND: and },
    select: {
      id: true,
      partId: true,
      buildingId: true,
      qty: true,
      reservedQty: true,
      updatedAt: true,
      part: {
        select: {
          id: true,
          code: true,
          name: true,
          unit: true,
          category: true,
          itemType: true,
          minStock: true,
          isActive: true,
        },
      },
      building: { select: { id: true, buildingCode: true, buildingName: true } },
    },
    orderBy: [{ part: { code: "asc" } }, { buildingId: "asc" }],
  });
  let mapped = rows.map(balanceDto);
  if (filters.status) mapped = mapped.filter((row) => row.status === filters.status);
  const direction = filters.order === "asc" ? 1 : -1;
  mapped.sort((a, b) => {
    if (filters.sort === "qty") return (a.qty - b.qty) * direction;
    if (filters.sort === "updatedAt") {
      return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * direction;
    }
    return a.part.code.localeCompare(b.part.code) * direction || a.buildingId - b.buildingId;
  });
  const total = mapped.length;
  const start = (filters.page - 1) * filters.pageSize;
  return {
    ok: true,
    data: {
      rows: mapped.slice(start, start + filters.pageSize),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

export async function listLowStock(
  actor: AuthContext,
  filters: BalanceListFilters,
): Promise<InventoryResult<{ rows: BalanceDto[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.StockBalanceWhereInput[] = [
    inventoryBalancesScope(actor),
    { part: { minStock: { gt: 0 } } },
  ];
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.q || filters.category) {
    and.push({
      part: {
        ...(filters.q
          ? {
              OR: [
                { code: { contains: filters.q, mode: "insensitive" } },
                { name: { contains: filters.q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.category
          ? { category: { equals: filters.category, mode: "insensitive" } }
          : {}),
      },
    });
  }
  const rows = await prisma.stockBalance.findMany({
    where: { AND: and },
    select: {
      id: true,
      partId: true,
      buildingId: true,
      qty: true,
      reservedQty: true,
      updatedAt: true,
      part: {
        select: {
          id: true,
          code: true,
          name: true,
          unit: true,
          category: true,
          itemType: true,
          minStock: true,
          isActive: true,
        },
      },
      building: { select: { id: true, buildingCode: true, buildingName: true } },
    },
    orderBy: [{ qty: "asc" }, { partId: "asc" }],
  });
  const mapped = rows
    .map(balanceDto)
    .filter((row) => row.qty < row.part.minStock)
    .sort((a, b) => a.qty - b.qty || a.part.code.localeCompare(b.part.code));
  const total = mapped.length;
  const start = (filters.page - 1) * filters.pageSize;
  return {
    ok: true,
    data: {
      rows: mapped.slice(start, start + filters.pageSize),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  };
}

export type InventoryStats = {
  totalItems: number;
  lowStock: number;
  outOfStock: number;
  inStock: number;
  pendingRequests: number;
  pendingAdjustments: number;
  stockHealth: { inStock: number; lowStock: number; outOfStock: number };
};

export async function getInventoryStats(
  actor: AuthContext,
): Promise<InventoryResult<InventoryStats>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  const balances = await prisma.stockBalance.findMany({
    where: inventoryBalancesScope(actor),
    select: { qty: true, part: { select: { minStock: true } } },
  });
  const statuses = balances.map((row) => stockStatus(row.qty, row.part.minStock));
  const inStock = statuses.filter((status) => status === "IN_STOCK").length;
  const lowStock = statuses.filter((status) => status === "LOW_STOCK").length;
  const outOfStock = statuses.filter((status) => status === "OUT_OF_STOCK").length;
  const totalItems = actor.globalBuildingScope
    ? await prisma.sparePart.count({ where: { isActive: true } })
    : (
        await prisma.stockBalance.findMany({
          where: { ...inventoryBalancesScope(actor), part: { isActive: true } },
          select: { partId: true },
          distinct: ["partId"],
        })
      ).length;
  const [pendingRequests, pendingAdjustments] = await Promise.all([
    prisma.purchaseRequest.count({
      where: {
        AND: [
          scopedBuildingWhere(actor),
          {
            status: {
              in: ["DRAFT", "SUBMITTED", "PENDING_APPROVAL"],
            },
          },
        ],
      },
    }),
    prisma.stockAdjustment.count({
      where: { AND: [scopedBuildingWhere(actor), { status: "PENDING" }] },
    }),
  ]);
  return {
    ok: true,
    data: {
      totalItems,
      lowStock,
      outOfStock,
      inStock,
      pendingRequests,
      pendingAdjustments,
      stockHealth: { inStock, lowStock, outOfStock },
    },
  };
}

// ---------------------------------------------------------------------------
// Movements
// ---------------------------------------------------------------------------

export async function listMovements(
  actor: AuthContext,
  filters: MovementListFilters,
): Promise<InventoryResult<{ rows: MovementDto[]; total: number; page: number; pageSize: number }>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.StockMovementWhereInput[] = [inventoryMovementsScope(actor)];
  if (filters.type) and.push({ type: filters.type });
  if (filters.status) and.push({ status: filters.status });
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.partId !== undefined) and.push({ partId: filters.partId });
  if (filters.refType) and.push({ refType: filters.refType });
  if (filters.from) and.push({ occurredAt: { gte: jakartaStart(filters.from) } });
  if (filters.to) and.push({ occurredAt: { lt: jakartaEndExclusive(filters.to) } });
  if (filters.q) {
    and.push({
      OR: [
        { referenceNumber: { contains: filters.q, mode: "insensitive" } },
        { reason: { contains: filters.q, mode: "insensitive" } },
        { notes: { contains: filters.q, mode: "insensitive" } },
        { refId: { contains: filters.q, mode: "insensitive" } },
        { part: { code: { contains: filters.q, mode: "insensitive" } } },
        { part: { name: { contains: filters.q, mode: "insensitive" } } },
        { createdBy: { name: { contains: filters.q, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.StockMovementWhereInput = { AND: and };
  const direction = filters.order === "asc" ? "asc" : "desc";
  const orderBy: Prisma.StockMovementOrderByWithRelationInput[] = [
    filters.sort === "qty"
      ? { qty: direction }
      : filters.sort === "createdAt"
        ? { createdAt: direction }
        : { occurredAt: direction },
    { id: direction },
  ];
  const [total, rows] = await Promise.all([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
      select: movementSelect,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: { rows: rows.map(mapMovementRow), total, page: filters.page, pageSize: filters.pageSize },
  };
}

export async function getMovement(
  actor: AuthContext,
  id: number,
): Promise<InventoryResult<MovementDto>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  const row = await prisma.stockMovement.findFirst({
    where: { AND: [inventoryMovementsScope(actor), { id }] },
    select: movementSelect,
  });
  if (!row) return fail("NOT_FOUND", "Mutasi stok tidak ditemukan");
  return { ok: true, data: mapMovementRow(row) };
}

export async function postStockIn(
  actor: AuthContext,
  input: {
    partId: number;
    buildingId: number;
    qty: number;
    reason?: string | null;
    notes?: string | null;
    referenceNumber?: string | null;
    supplier?: string | null;
    sourceLocation?: string | null;
    destinationLocation?: string | null;
    occurredAt?: string | null;
    idempotencyKey?: string | null;
  },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<{ movement: MovementDto; balanceQty: number }>> {
  if (!can(actor, "inv:stock-in")) return fail("FORBIDDEN");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const building = await tx.building.findUnique({
        where: { id: input.buildingId },
        select: { id: true },
      });
      if (!building || !canAccessInventoryBuilding(actor, input.buildingId)) {
        return fail("NOT_FOUND", "Gedung tidak ditemukan");
      }
      const part = await tx.sparePart.findUnique({
        where: { id: input.partId },
        select: { id: true, isActive: true },
      });
      if (!part) return fail("NOT_FOUND", "Part tidak ditemukan");
      if (!part.isActive) return fail("PART_INACTIVE", "Part tidak aktif");
      if (input.idempotencyKey) {
        const existing = await tx.stockMovement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          select: movementSelect,
        });
        if (existing) {
          if (
            existing.partId !== input.partId ||
            existing.buildingId !== input.buildingId ||
            existing.type !== "IN" ||
            existing.qty !== input.qty
          ) {
            throw new InvTxAbort(
              fail("IDEMPOTENCY_CONFLICT", "Idempotency key sudah digunakan untuk transaksi lain"),
            );
          }
          const balance = await tx.stockBalance.findUnique({
            where: { partId_buildingId: { partId: input.partId, buildingId: input.buildingId } },
            select: { qty: true },
          });
          return {
            ok: true as const,
            data: { movement: mapMovementRow(existing), balanceQty: balance?.qty ?? 0 },
          };
        }
      }
      const balance = await incrementBalanceTx(tx, input.partId, input.buildingId, input.qty);
      const movement = await tx.stockMovement.create({
        data: {
          partId: input.partId,
          buildingId: input.buildingId,
          type: "IN",
          status: "POSTED",
          qty: input.qty,
          reason: input.reason ?? null,
          notes: input.notes ?? null,
          refType: "RECEIVING",
          referenceNumber: input.referenceNumber ?? null,
          supplier: input.supplier ?? null,
          sourceLocation: input.sourceLocation ?? null,
          destinationLocation: input.destinationLocation ?? null,
          occurredAt: parseDateOrNow(input.occurredAt),
          idempotencyKey: input.idempotencyKey ?? null,
          createdById: actor.userId,
        },
        select: movementSelect,
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "INV_STOCK_IN",
          module: "inventory",
          entityType: "stock_movements",
          entityId: movement.id,
          newValues: {
            partId: input.partId,
            buildingId: input.buildingId,
            qty: input.qty,
            balanceQty: balance.qty,
            referenceNumber: input.referenceNumber ?? null,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return {
        ok: true as const,
        data: { movement: mapMovementRow(movement), balanceQty: balance.qty },
      };
    });
    return result;
  } catch (error) {
    if (error instanceof InvTxAbort) return error.failure;
    if (isPrismaError(error, "P2002")) {
      return fail("IDEMPOTENCY_CONFLICT", "Idempotency key sudah digunakan untuk transaksi lain");
    }
    throw error;
  }
}

export const receiveStock = postStockIn;

// ---------------------------------------------------------------------------
// Adjustments
// ---------------------------------------------------------------------------

export async function listAdjustments(
  actor: AuthContext,
  filters: AdjustmentListFilters,
): Promise<
  InventoryResult<{ rows: AdjustmentDto[]; total: number; page: number; pageSize: number }>
> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.StockAdjustmentWhereInput[] = [scopedBuildingWhere(actor)];
  if (filters.status) and.push({ status: filters.status });
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  const where: Prisma.StockAdjustmentWhereInput = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.stockAdjustment.count({ where }),
    prisma.stockAdjustment.findMany({
      where,
      select: adjustmentSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: { rows: rows.map(mapAdjustmentRow), total, page: filters.page, pageSize: filters.pageSize },
  };
}

export async function createAdjustment(
  actor: AuthContext,
  input: {
    partId: number;
    buildingId: number;
    adjustmentQty: number;
    reason: string;
    notes?: string | null;
  },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<AdjustmentDto>> {
  if (!can(actor, "inv:adjust")) return fail("FORBIDDEN");
  if (input.reason.trim().length < INVENTORY_REASON_MIN) {
    return fail("INVALID_INPUT", `Alasan minimal ${INVENTORY_REASON_MIN} karakter`, {
      field: "reason",
    });
  }
  if (!Number.isInteger(input.adjustmentQty) || input.adjustmentQty === 0) {
    return fail("INVALID_INPUT", "adjustmentQty harus bilangan bulat bukan 0", {
      field: "adjustmentQty",
    });
  }
  const result = await prisma.$transaction(async (tx) => {
    const building = await tx.building.findUnique({
      where: { id: input.buildingId },
      select: { id: true },
    });
    if (!building || !canAccessInventoryBuilding(actor, input.buildingId)) {
      return fail("NOT_FOUND", "Gedung tidak ditemukan");
    }
    const part = await tx.sparePart.findUnique({
      where: { id: input.partId },
      select: { id: true, isActive: true },
    });
    if (!part) return fail("NOT_FOUND", "Part tidak ditemukan");
    if (!part.isActive) return fail("PART_INACTIVE", "Part tidak aktif");
    const balance = await tx.stockBalance.findUnique({
      where: { partId_buildingId: { partId: input.partId, buildingId: input.buildingId } },
      select: { qty: true },
    });
    const previousQty = balance?.qty ?? 0;
    const newQty = previousQty + input.adjustmentQty;
    if (newQty < 0) {
      return fail("INSUFFICIENT_STOCK", "Stok tidak mencukupi untuk penyesuaian", {
        available: previousQty,
        adjustmentQty: input.adjustmentQty,
      });
    }
    const created = await tx.stockAdjustment.create({
      data: {
        partId: input.partId,
        buildingId: input.buildingId,
        previousQty,
        adjustmentQty: input.adjustmentQty,
        newQty,
        reason: input.reason.trim(),
        notes: input.notes ?? null,
        status: "PENDING",
        requestedById: actor.userId,
      },
      select: adjustmentSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "INV_ADJUST_REQUEST",
        module: "inventory",
        entityType: "stock_adjustments",
        entityId: created.id,
        newValues: {
          partId: input.partId,
          buildingId: input.buildingId,
          previousQty,
          adjustmentQty: input.adjustmentQty,
          newQty,
          reason: input.reason.trim(),
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapAdjustmentRow(created) };
  });
  return result;
}

export async function decideAdjustment(
  actor: AuthContext,
  id: number,
  input: { decision: "APPROVED" | "REJECTED"; note?: string | null },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<AdjustmentDto>> {
  if (!can(actor, "inv:adjust-approve")) return fail("FORBIDDEN");
  if (actor.role !== "CHIEF") {
    return fail("WRONG_APPROVER_ROLE", "Hanya Chief Engineering yang dapat menyetujui adjustment");
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const adjustment = await tx.stockAdjustment.findFirst({
        where: { AND: [scopedBuildingWhere(actor), { id }] },
        select: adjustmentSelect,
      });
      if (!adjustment) return fail("NOT_FOUND", "Adjustment tidak ditemukan");
      if (adjustment.status !== "PENDING") {
        return fail("APPROVAL_NOT_PENDING", "Adjustment sudah diputuskan");
      }
      if (adjustment.requestedById === actor.userId) {
        return fail("SELF_APPROVAL", "Pemohon tidak dapat menyetujui adjustment sendiri");
      }
      const now = new Date();
      if (input.decision === "REJECTED") {
        const updated = await tx.stockAdjustment.updateMany({
          where: { id: adjustment.id, status: "PENDING" },
          data: {
            status: "REJECTED",
            approvedById: actor.userId,
            approvedAt: now,
            decisionNote: input.note ?? null,
          },
        });
        if (updated.count === 0) {
          return fail("STALE", "Adjustment telah berubah. Muat ulang.");
        }
        await recordAudit(
          {
            actorUserId: actor.userId,
            action: "INV_ADJUST_REJECT",
            module: "inventory",
            entityType: "stock_adjustments",
            entityId: adjustment.id,
            oldValues: { status: "PENDING" },
            newValues: { status: "REJECTED", decisionNote: input.note ?? null },
            ...metaFields(meta),
          },
          tx,
        );
        const fresh = await tx.stockAdjustment.findUniqueOrThrow({
          where: { id: adjustment.id },
          select: adjustmentSelect,
        });
        return { ok: true as const, data: mapAdjustmentRow(fresh) };
      }

      const applied = await adjustBalanceTx(
        tx,
        adjustment.partId,
        adjustment.buildingId,
        adjustment.adjustmentQty,
      );
      if (!applied.ok) {
        return fail("INSUFFICIENT_STOCK", "Stok tidak mencukupi untuk adjustment", {
          partId: adjustment.partId,
          buildingId: adjustment.buildingId,
          adjustmentQty: adjustment.adjustmentQty,
        });
      }
      const movement = await tx.stockMovement.create({
        data: {
          partId: adjustment.partId,
          buildingId: adjustment.buildingId,
          type: "ADJUST",
          status: "POSTED",
          qty: adjustment.adjustmentQty,
          reason: adjustment.reason,
          notes: adjustment.notes,
          refType: "ADJUSTMENT",
          refId: String(adjustment.id),
          referenceNumber: inventoryId("ADJ", adjustment.id),
          approvedById: actor.userId,
          approvedAt: now,
          createdById: adjustment.requestedById,
        },
        select: { id: true },
      });
      const updated = await tx.stockAdjustment.updateMany({
        where: { id: adjustment.id, status: "PENDING" },
        data: {
          status: "APPROVED",
          approvedById: actor.userId,
          approvedAt: now,
          decisionNote: input.note ?? null,
          movementId: movement.id,
        },
      });
      if (updated.count === 0) {
        throw new InvTxAbort(fail("STALE", "Adjustment telah berubah. Muat ulang."));
      }
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "INV_ADJUST_APPROVE",
          module: "inventory",
          entityType: "stock_adjustments",
          entityId: adjustment.id,
          oldValues: { status: "PENDING", previousQty: adjustment.previousQty },
          newValues: {
            status: "APPROVED",
            adjustmentQty: adjustment.adjustmentQty,
            balanceQty: applied.qty,
            movementId: movement.id,
          },
          ...metaFields(meta),
        },
        tx,
      );
      const fresh = await tx.stockAdjustment.findUniqueOrThrow({
        where: { id: adjustment.id },
        select: adjustmentSelect,
      });
      return { ok: true as const, data: mapAdjustmentRow(fresh) };
    });
    return result;
  } catch (error) {
    if (error instanceof InvTxAbort) return error.failure;
    throw error;
  }
}

export const approveAdjustment = decideAdjustment;

// ---------------------------------------------------------------------------
// Stock opname
// ---------------------------------------------------------------------------

export async function listStockCounts(
  actor: AuthContext,
  filters: StockCountListFilters,
): Promise<
  InventoryResult<{ rows: StockCountDto[]; total: number; page: number; pageSize: number }>
> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.StockCountWhereInput[] = [scopedBuildingWhere(actor)];
  if (filters.status) and.push({ status: filters.status });
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  const where: Prisma.StockCountWhereInput = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.stockCount.count({ where }),
    prisma.stockCount.findMany({
      where,
      select: stockCountSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: { rows: rows.map(mapStockCountRow), total, page: filters.page, pageSize: filters.pageSize },
  };
}

export const listOpnames = listStockCounts;

export async function createStockCount(
  actor: AuthContext,
  input: {
    buildingId: number;
    notes?: string | null;
    items: { partId: number; countedQty: number; notes?: string | null }[];
  },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<StockCountDto>> {
  if (!can(actor, "inv:opname")) return fail("FORBIDDEN");
  if (input.items.length === 0) return fail("INVALID_INPUT", "Minimal satu item opname");
  const result = await prisma.$transaction(async (tx) => {
    const building = await tx.building.findUnique({
      where: { id: input.buildingId },
      select: { id: true },
    });
    if (!building || !canAccessInventoryBuilding(actor, input.buildingId)) {
      return fail("NOT_FOUND", "Gedung tidak ditemukan");
    }
    const partIds = [...new Set(input.items.map((item) => item.partId))];
    const parts = await tx.sparePart.findMany({
      where: { id: { in: partIds } },
      select: { id: true, isActive: true },
    });
    if (parts.length !== partIds.length) return fail("NOT_FOUND", "Part tidak ditemukan");
    if (parts.some((part) => !part.isActive)) {
      return fail("PART_INACTIVE", "Part tidak aktif tidak dapat diopname");
    }
    const balances = await tx.stockBalance.findMany({
      where: { buildingId: input.buildingId, partId: { in: partIds } },
      select: { partId: true, qty: true },
    });
    const qtyByPart = new Map(balances.map((balance) => [balance.partId, balance.qty]));
    const created = await tx.stockCount.create({
      data: {
        buildingId: input.buildingId,
        status: "SUBMITTED",
        requestedById: actor.userId,
        notes: input.notes ?? null,
        items: {
          create: input.items.map((item) => {
            const systemQty = qtyByPart.get(item.partId) ?? 0;
            return {
              partId: item.partId,
              systemQty,
              countedQty: item.countedQty,
              varianceQty: item.countedQty - systemQty,
              notes: item.notes ?? null,
            };
          }),
        },
      },
      select: stockCountSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "INV_OPNAME_CREATE",
        module: "inventory",
        entityType: "stock_counts",
        entityId: created.id,
        newValues: {
          buildingId: input.buildingId,
          itemCount: input.items.length,
          variances: created.items
            .filter((item) => item.varianceQty !== 0)
            .map((item) => ({ partId: item.partId, varianceQty: item.varianceQty })),
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapStockCountRow(created) };
  });
  return result;
}

export const createOpname = createStockCount;

export async function decideStockCount(
  actor: AuthContext,
  id: number,
  input: { decision: "APPROVED" | "REJECTED"; note?: string | null },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<StockCountDto>> {
  if (!can(actor, "inv:adjust-approve")) return fail("FORBIDDEN");
  if (actor.role !== "CHIEF") {
    return fail("WRONG_APPROVER_ROLE", "Hanya Chief Engineering yang dapat menyetujui opname");
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const count = await tx.stockCount.findFirst({
        where: { AND: [scopedBuildingWhere(actor), { id }] },
        select: stockCountSelect,
      });
      if (!count) return fail("NOT_FOUND", "Stock opname tidak ditemukan");
      if (count.status !== "SUBMITTED") {
        return fail("APPROVAL_NOT_PENDING", "Stock opname sudah diputuskan");
      }
      if (count.requestedById === actor.userId) {
        return fail("SELF_APPROVAL", "Pemohon tidak dapat menyetujui opname sendiri");
      }
      const now = new Date();
      if (input.decision === "REJECTED") {
        const updated = await tx.stockCount.updateMany({
          where: { id: count.id, status: "SUBMITTED" },
          data: {
            status: "REJECTED",
            approvedById: actor.userId,
            approvedAt: now,
            decisionNote: input.note ?? null,
          },
        });
        if (updated.count === 0) return fail("STALE", "Stock opname telah berubah. Muat ulang.");
        await recordAudit(
          {
            actorUserId: actor.userId,
            action: "INV_OPNAME_REJECT",
            module: "inventory",
            entityType: "stock_counts",
            entityId: count.id,
            oldValues: { status: "SUBMITTED" },
            newValues: { status: "REJECTED", decisionNote: input.note ?? null },
            ...metaFields(meta),
          },
          tx,
        );
        const fresh = await tx.stockCount.findUniqueOrThrow({
          where: { id: count.id },
          select: stockCountSelect,
        });
        return { ok: true as const, data: mapStockCountRow(fresh) };
      }

      const movementIds: number[] = [];
      for (const item of count.items) {
        if (item.varianceQty === 0) continue;
        const locked = await lockBalanceTx(tx, item.partId, count.buildingId);
        const currentQty = locked?.qty ?? 0;
        if (currentQty !== item.systemQty) {
          throw new InvTxAbort(
            fail(
              "STALE",
              "Stok berubah sejak opname dibuat. Buat ulang opname untuk snapshot terbaru.",
              { partId: item.partId, systemQty: item.systemQty, currentQty },
            ),
          );
        }
        if (item.varianceQty < 0 && !locked) {
          throw new InvTxAbort(
            fail("INSUFFICIENT_STOCK", "Stok tidak mencukupi untuk selisih opname", {
              partId: item.partId,
            }),
          );
        }
        const applied = await adjustBalanceTx(
          tx,
          item.partId,
          count.buildingId,
          item.varianceQty,
        );
        if (!applied.ok) {
          throw new InvTxAbort(
            fail("INSUFFICIENT_STOCK", "Stok tidak mencukupi untuk selisih opname", {
              partId: item.partId,
            }),
          );
        }
        const movement = await tx.stockMovement.create({
          data: {
            partId: item.partId,
            buildingId: count.buildingId,
            type: "ADJUST",
            status: "POSTED",
            qty: item.varianceQty,
            reason: `Stock opname ${inventoryId("OPN", count.id)}`,
            notes: item.notes ?? count.notes,
            refType: "OPNAME",
            refId: String(count.id),
            referenceNumber: inventoryId("OPN", count.id),
            approvedById: actor.userId,
            approvedAt: now,
            createdById: count.requestedById,
          },
          select: { id: true },
        });
        movementIds.push(movement.id);
      }
      const updated = await tx.stockCount.updateMany({
        where: { id: count.id, status: "SUBMITTED" },
        data: {
          status: "APPROVED",
          approvedById: actor.userId,
          approvedAt: now,
          decisionNote: input.note ?? null,
        },
      });
      if (updated.count === 0) {
        throw new InvTxAbort(fail("STALE", "Stock opname telah berubah. Muat ulang."));
      }
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "INV_OPNAME_APPROVE",
          module: "inventory",
          entityType: "stock_counts",
          entityId: count.id,
          oldValues: { status: "SUBMITTED" },
          newValues: {
            status: "APPROVED",
            movementIds,
            variances: count.items
              .filter((item) => item.varianceQty !== 0)
              .map((item) => ({ partId: item.partId, varianceQty: item.varianceQty })),
          },
          ...metaFields(meta),
        },
        tx,
      );
      const fresh = await tx.stockCount.findUniqueOrThrow({
        where: { id: count.id },
        select: stockCountSelect,
      });
      return { ok: true as const, data: mapStockCountRow(fresh) };
    });
    return result;
  } catch (error) {
    if (error instanceof InvTxAbort) return error.failure;
    throw error;
  }
}

export const decideOpname = decideStockCount;
export const approveOpname = decideStockCount;

// ---------------------------------------------------------------------------
// Purchase requests
// ---------------------------------------------------------------------------

function prRequiredRole(total: Prisma.Decimal, threshold: Prisma.Decimal | null): string {
  return threshold !== null && total.gte(threshold) ? "BUILDING_MANAGER" : "CHIEF";
}

function bmThreshold(): Prisma.Decimal | null {
  const raw = process.env.INV_PR_BM_ABOVE?.trim();
  if (!raw || !/^\d+$/.test(raw)) return null;
  return new Prisma.Decimal(raw);
}

export async function listPurchaseRequests(
  actor: AuthContext,
  filters: PurchaseRequestListFilters,
): Promise<
  InventoryResult<{ rows: PurchaseRequestDto[]; total: number; page: number; pageSize: number }>
> {
  if (!can(actor, "inv:pr-read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return {
      ok: true,
      data: { rows: [], total: 0, page: filters.page, pageSize: filters.pageSize },
    };
  }
  const and: Prisma.PurchaseRequestWhereInput[] = [scopedBuildingWhere(actor)];
  if (filters.status) and.push({ status: filters.status });
  if (filters.buildingId !== undefined) and.push({ buildingId: filters.buildingId });
  if (filters.q) {
    and.push({
      OR: [
        { notes: { contains: filters.q, mode: "insensitive" } },
        { requestedBy: { name: { contains: filters.q, mode: "insensitive" } } },
        { items: { some: { part: { code: { contains: filters.q, mode: "insensitive" } } } } },
        { items: { some: { part: { name: { contains: filters.q, mode: "insensitive" } } } } },
      ],
    });
  }
  const where: Prisma.PurchaseRequestWhereInput = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.purchaseRequest.count({ where }),
    prisma.purchaseRequest.findMany({
      where,
      select: prSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return {
    ok: true,
    data: { rows: rows.map(mapPrRow), total, page: filters.page, pageSize: filters.pageSize },
  };
}

export const listPrs = listPurchaseRequests;

export async function getPurchaseRequest(
  actor: AuthContext,
  id: number,
): Promise<InventoryResult<PurchaseRequestDto>> {
  if (!can(actor, "inv:pr-read")) return fail("FORBIDDEN");
  const row = await prisma.purchaseRequest.findFirst({
    where: { AND: [scopedBuildingWhere(actor), { id }] },
    select: prSelect,
  });
  if (!row) return fail("NOT_FOUND", "Purchase request tidak ditemukan");
  return { ok: true, data: mapPrRow(row) };
}

export async function createPurchaseRequest(
  actor: AuthContext,
  input: {
    buildingId: number;
    neededBy?: string | null;
    notes?: string | null;
    items: { partId: number; qty: number; unitCost?: string | null; notes?: string | null }[];
  },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<PurchaseRequestDto>> {
  if (!can(actor, "inv:pr-create")) return fail("FORBIDDEN");
  if (input.items.length === 0) return fail("INVALID_INPUT", "Minimal satu item purchase request");
  const result = await prisma.$transaction(async (tx) => {
    const building = await tx.building.findUnique({
      where: { id: input.buildingId },
      select: { id: true },
    });
    if (!building || !canAccessInventoryBuilding(actor, input.buildingId)) {
      return fail("NOT_FOUND", "Gedung tidak ditemukan");
    }
    const partIds = [...new Set(input.items.map((item) => item.partId))];
    const parts = await tx.sparePart.findMany({
      where: { id: { in: partIds } },
      select: { id: true, isActive: true, unitCost: true, unit: true },
    });
    if (parts.length !== partIds.length) return fail("NOT_FOUND", "Part tidak ditemukan");
    if (parts.some((part) => !part.isActive)) {
      return fail("PART_INACTIVE", "Part tidak aktif tidak dapat diminta");
    }
    const partById = new Map(parts.map((part) => [part.id, part]));
    const threshold = bmThreshold();
    let total = new Prisma.Decimal(0);
    const itemRows = input.items.map((item) => {
      const part = partById.get(item.partId)!;
      const unitCost =
        item.unitCost != null && item.unitCost !== ""
          ? new Prisma.Decimal(item.unitCost)
          : part.unitCost;
      if (unitCost) total = total.plus(unitCost.mul(item.qty));
      return {
        partId: item.partId,
        qty: item.qty,
        unitCost,
        notes: item.notes ?? null,
      };
    });
    const created = await tx.purchaseRequest.create({
      data: {
        buildingId: input.buildingId,
        status: "PENDING_APPROVAL",
        requestedById: actor.userId,
        neededBy: input.neededBy ? new Date(input.neededBy) : null,
        notes: input.notes ?? null,
        requiredRole: prRequiredRole(total, threshold),
        totalEstimatedCost: total,
        items: { create: itemRows },
      },
      select: prSelect,
    });
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: "INV_PR_CREATE",
        module: "inventory",
        entityType: "purchase_requests",
        entityId: created.id,
        newValues: {
          buildingId: input.buildingId,
          totalEstimatedCost: total.toFixed(2),
          requiredRole: created.requiredRole,
          itemCount: itemRows.length,
        },
        ...metaFields(meta),
      },
      tx,
    );
    return { ok: true as const, data: mapPrRow(created) };
  });
  return result;
}

export const createPr = createPurchaseRequest;

export async function decidePurchaseRequest(
  actor: AuthContext,
  id: number,
  input: { decision: "APPROVED" | "REJECTED"; note?: string | null },
  meta?: Partial<AuditMeta>,
): Promise<InventoryResult<PurchaseRequestDto>> {
  if (!can(actor, "inv:pr-approve")) return fail("FORBIDDEN");
  if (actor.role !== "CHIEF" && actor.role !== "BUILDING_MANAGER") {
    return fail("WRONG_APPROVER_ROLE", "Hanya Building Manager atau Chief yang dapat menyetujui PR");
  }
  const result = await prisma.$transaction(async (tx) => {
    const pr = await tx.purchaseRequest.findFirst({
      where: { AND: [scopedBuildingWhere(actor), { id }] },
      select: prSelect,
    });
    if (!pr) return fail("NOT_FOUND", "Purchase request tidak ditemukan");
    if (pr.status !== "PENDING_APPROVAL" && pr.status !== "SUBMITTED") {
      return fail("APPROVAL_NOT_PENDING", "Purchase request sudah diputuskan");
    }
    if (pr.requestedById === actor.userId) {
      return fail("SELF_APPROVAL", "Pemohon tidak dapat menyetujui purchase request sendiri");
    }
    if (actor.role === "BUILDING_MANAGER") {
      const threshold = bmThreshold();
      if (threshold === null || pr.totalEstimatedCost.lt(threshold)) {
        return fail("WRONG_APPROVER_ROLE", "Nilai PR di luar batas kewenangan Building Manager");
      }
    }
    const updated = await tx.purchaseRequest.updateMany({
      where: { id: pr.id, status: { in: ["PENDING_APPROVAL", "SUBMITTED"] } },
      data: {
        status: input.decision,
        approvedById: actor.userId,
        approvedAt: new Date(),
        decisionNote: input.note ?? null,
      },
    });
    if (updated.count === 0) return fail("STALE", "Purchase request telah berubah. Muat ulang.");
    await recordAudit(
      {
        actorUserId: actor.userId,
        action: input.decision === "APPROVED" ? "INV_PR_APPROVE" : "INV_PR_REJECT",
        module: "inventory",
        entityType: "purchase_requests",
        entityId: pr.id,
        oldValues: { status: pr.status },
        newValues: { status: input.decision, decisionNote: input.note ?? null },
        ...metaFields(meta),
      },
      tx,
    );
    const fresh = await tx.purchaseRequest.findUniqueOrThrow({
      where: { id: pr.id },
      select: prSelect,
    });
    return { ok: true as const, data: mapPrRow(fresh) };
  });
  return result;
}

export const approvePurchaseRequest = decidePurchaseRequest;

// ---------------------------------------------------------------------------
// Reports (real scoped queries only)
// ---------------------------------------------------------------------------

export async function getInventoryReport(
  actor: AuthContext,
  filters: InventoryReportFilters,
): Promise<
  InventoryResult<{
    filters: InventoryReportFilters;
    summary: {
      totalItems: number;
      totalOnHand: number;
      lowStock: number;
      outOfStock: number;
      movementsIn: { count: number; qty: number };
      movementsOut: { count: number; qty: number };
      movementsAdjust: { count: number; qty: number };
    };
    stockRows: BalanceDto[];
    consumption: { partId: number; code: string; name: string; unit: string; qty: number; count: number }[];
    warehouseRows: {
      buildingId: number;
      code: string;
      name: string;
      itemCount: number;
      totalQty: number;
      lowStock: number;
      outOfStock: number;
    }[];
    movements: MovementDto[];
  }>
> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (filters.buildingId !== undefined && !canAccessInventoryBuilding(actor, filters.buildingId)) {
    return fail("NOT_FOUND", "Gedung tidak ditemukan");
  }
  const balanceWhere: Prisma.StockBalanceWhereInput = {
    AND: [
      inventoryBalancesScope(actor),
      ...(filters.buildingId !== undefined ? [{ buildingId: filters.buildingId }] : []),
      ...(filters.partId !== undefined ? [{ partId: filters.partId }] : []),
      ...(filters.category
        ? [{ part: { category: { equals: filters.category, mode: "insensitive" as const } } }]
        : []),
    ],
  };
  const balanceRows = await prisma.stockBalance.findMany({
    where: balanceWhere,
    select: {
      id: true,
      partId: true,
      buildingId: true,
      qty: true,
      reservedQty: true,
      updatedAt: true,
      part: {
        select: {
          id: true,
          code: true,
          name: true,
          unit: true,
          category: true,
          itemType: true,
          minStock: true,
          isActive: true,
        },
      },
      building: { select: { id: true, buildingCode: true, buildingName: true } },
    },
    orderBy: [{ part: { code: "asc" } }, { buildingId: "asc" }],
  });
  const stockRows = balanceRows.map(balanceDto);

  const and: Prisma.StockMovementWhereInput[] = [
    inventoryMovementsScope(actor),
    ...(filters.buildingId !== undefined ? [{ buildingId: filters.buildingId }] : []),
    ...(filters.partId !== undefined ? [{ partId: filters.partId }] : []),
    ...(filters.category
      ? [{ part: { category: { equals: filters.category, mode: "insensitive" as const } } }]
      : []),
    ...(filters.from ? [{ occurredAt: { gte: jakartaStart(filters.from) } }] : []),
    ...(filters.to ? [{ occurredAt: { lt: jakartaEndExclusive(filters.to) } }] : []),
  ];
  const movementRows = await prisma.stockMovement.findMany({
    where: { AND: and },
    select: movementSelect,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: 500,
  });
  const movements = movementRows.map(mapMovementRow);

  const sums = { IN: { count: 0, qty: 0 }, OUT: { count: 0, qty: 0 }, ADJUST: { count: 0, qty: 0 } };
  for (const movement of movementRows) {
    const bucket = sums[movement.type as keyof typeof sums];
    bucket.count += 1;
    bucket.qty += movement.qty;
  }
  const consumptionMap = new Map<
    number,
    { partId: number; code: string; name: string; unit: string; qty: number; count: number }
  >();
  for (const movement of movementRows) {
    if (movement.type !== "OUT") continue;
    const current = consumptionMap.get(movement.partId) ?? {
      partId: movement.partId,
      code: movement.part.code,
      name: movement.part.name,
      unit: movement.part.unit,
      qty: 0,
      count: 0,
    };
    current.qty += Math.abs(movement.qty);
    current.count += 1;
    consumptionMap.set(movement.partId, current);
  }
  const consumption = [...consumptionMap.values()].sort((a, b) => b.qty - a.qty);

  const warehouseMap = new Map<
    number,
    {
      buildingId: number;
      code: string;
      name: string;
      itemCount: number;
      totalQty: number;
      lowStock: number;
      outOfStock: number;
    }
  >();
  for (const row of stockRows) {
    const current = warehouseMap.get(row.buildingId) ?? {
      buildingId: row.buildingId,
      code: row.building.code,
      name: row.building.name,
      itemCount: 0,
      totalQty: 0,
      lowStock: 0,
      outOfStock: 0,
    };
    current.itemCount += 1;
    current.totalQty += row.qty;
    if (row.status === "LOW_STOCK") current.lowStock += 1;
    if (row.status === "OUT_OF_STOCK") current.outOfStock += 1;
    warehouseMap.set(row.buildingId, current);
  }
  return {
    ok: true,
    data: {
      filters,
      summary: {
        totalItems: stockRows.length,
        totalOnHand: stockRows.reduce((sum, row) => sum + row.qty, 0),
        lowStock: stockRows.filter((row) => row.status === "LOW_STOCK").length,
        outOfStock: stockRows.filter((row) => row.status === "OUT_OF_STOCK").length,
        movementsIn: sums.IN,
        movementsOut: sums.OUT,
        movementsAdjust: sums.ADJUST,
      },
      stockRows,
      consumption,
      warehouseRows: [...warehouseMap.values()],
      movements,
    },
  };
}

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

export async function exportInventoryReportCsv(
  actor: AuthContext,
  filters: InventoryReportFilters,
): Promise<InventoryResult<{ filename: string; csv: string }>> {
  if (!can(actor, "inv:read")) return fail("FORBIDDEN");
  if (!can(actor, "report.export")) return fail("FORBIDDEN");
  const report = await getInventoryReport(actor, filters);
  if (!report.ok) return report;
  const lines: string[] = [];
  lines.push(
    ["Part Code", "Part Name", "Category", "Unit", "Building", "On Hand", "Reserved", "Available", "Min Stock", "Status"].map(csvCell).join(","),
  );
  for (const row of report.data.stockRows) {
    lines.push(
      [
        row.part.code,
        row.part.name,
        row.part.category ?? "",
        row.part.unit,
        row.building.name,
        row.qty,
        row.reservedQty,
        row.availableQty,
        row.part.minStock,
        row.status,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    data: { filename: `inventory-report-${stamp}.csv`, csv: `${lines.join("\r\n")}\r\n` },
  };
}
