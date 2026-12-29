import { z } from "zod";
import {
  INVENTORY_ITEM_TYPES,
  INVENTORY_REASON_MIN,
  INVENTORY_TEXT_MAX,
  PURCHASE_REQUEST_STATUSES,
  STOCK_ADJUSTMENT_STATUSES,
  STOCK_COUNT_STATUSES,
  STOCK_MOVEMENT_STATUSES,
  STOCK_MOVEMENT_TYPES,
  STOCK_STATUSES,
  isValidDateOnly,
  type InventoryItemType,
  type PurchaseRequestStatus,
  type StockAdjustmentStatus,
  type StockCountStatus,
  type StockMovementStatus,
  type StockMovementType,
  type StockStatus,
} from "@/lib/inventory/rules";

const positiveId = z.number().int().positive();
const nonNegativeInt = z.number().int().min(0).max(1_000_000_000);
const positiveQty = z.number().int().min(1).max(1_000_000_000);

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );

const requiredText = (min: number, max: number) => z.string().trim().min(min).max(max);

const decimalString = z.preprocess(
  (value) => {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "string" && value.trim() === "") return null;
    return value;
  },
  z
    .string()
    .trim()
    .regex(/^\d{1,10}(\.\d{1,2})?$/, "Nilai harus berupa angka desimal non-negatif")
    .nullable()
    .optional(),
);

const optionalDate = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z
    .string()
    .trim()
    .refine((value) => Number.isFinite(new Date(value).getTime()), "Tanggal tidak valid")
    .nullable()
    .optional(),
);

const updatedAtSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => Number.isFinite(new Date(value).getTime()), "updatedAt tidak valid");

// ---------------------------------------------------------------------------
// Master parts
// ---------------------------------------------------------------------------

export const partCreateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Kode minimal 2 karakter")
      .max(40)
      .transform((value) => value.toUpperCase())
      .refine((value) => /^[A-Z0-9][A-Z0-9._-]*$/.test(value), "Kode hanya huruf, angka, . _ -"),
    name: requiredText(2, 160),
    description: optionalText(2000),
    category: optionalText(80),
    itemType: z.enum(INVENTORY_ITEM_TYPES).default("SPARE_PART"),
    unit: requiredText(1, 30),
    brand: optionalText(80),
    partNumber: optionalText(100),
    minStock: nonNegativeInt.optional(),
    maxStock: nonNegativeInt.nullable().optional(),
    reorderPoint: nonNegativeInt.nullable().optional(),
    defaultBuildingId: positiveId.nullable().optional(),
    storageLocation: optionalText(120),
    unitCost: decimalString,
    barcode: optionalText(100),
    equipmentTypeIds: z.array(positiveId).max(100).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.maxStock === null ||
      value.maxStock === undefined ||
      value.maxStock >= (value.minStock ?? 0),
    { message: "maxStock tidak boleh lebih kecil dari minStock", path: ["maxStock"] },
  );

export const partUpdateSchema = z
  .object({
    name: requiredText(2, 160).optional(),
    description: optionalText(2000),
    category: optionalText(80),
    itemType: z.enum(INVENTORY_ITEM_TYPES).optional(),
    unit: requiredText(1, 30).optional(),
    brand: optionalText(80),
    partNumber: optionalText(100),
    minStock: nonNegativeInt.optional(),
    maxStock: nonNegativeInt.nullable().optional(),
    reorderPoint: nonNegativeInt.nullable().optional(),
    defaultBuildingId: positiveId.nullable().optional(),
    storageLocation: optionalText(120),
    unitCost: decimalString,
    barcode: optionalText(100),
    isActive: z.boolean().optional(),
    equipmentTypeIds: z.array(positiveId).max(100).optional(),
    updatedAt: updatedAtSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      Object.keys(value).some(
        (key) => key !== "updatedAt" && value[key as keyof typeof value] !== undefined,
      ),
    "Minimal satu field harus diisi",
  );

export const createPartSchema = partCreateSchema;
export const updatePartSchema = partUpdateSchema;

// ---------------------------------------------------------------------------
// Stock mutations
// ---------------------------------------------------------------------------

export const stockInSchema = z
  .object({
    partId: positiveId,
    buildingId: positiveId,
    qty: positiveQty,
    reason: optionalText(INVENTORY_TEXT_MAX),
    notes: optionalText(2000),
    referenceNumber: optionalText(120),
    supplier: optionalText(160),
    sourceLocation: optionalText(120),
    destinationLocation: optionalText(120),
    occurredAt: optionalDate,
    idempotencyKey: optionalText(120),
  })
  .strict();

export const adjustmentCreateSchema = z
  .object({
    partId: positiveId,
    buildingId: positiveId,
    adjustmentQty: z
      .number()
      .int()
      .refine((value) => value !== 0, "adjustmentQty tidak boleh 0")
      .refine((value) => Math.abs(value) <= 1_000_000_000, "adjustmentQty terlalu besar"),
    reason: requiredText(INVENTORY_REASON_MIN, INVENTORY_TEXT_MAX),
    notes: optionalText(2000),
  })
  .strict();

export const adjustmentDecisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: optionalText(INVENTORY_TEXT_MAX),
  })
  .strict();

export const createAdjustmentSchema = adjustmentCreateSchema;
export const decisionSchema = adjustmentDecisionSchema;

// ---------------------------------------------------------------------------
// Stock opname (physical count)
// ---------------------------------------------------------------------------

export const opnameItemSchema = z
  .object({
    partId: positiveId,
    countedQty: nonNegativeInt,
    notes: optionalText(INVENTORY_TEXT_MAX),
  })
  .strict();

export const opnameCreateSchema = z
  .object({
    buildingId: positiveId,
    notes: optionalText(2000),
    items: z.array(opnameItemSchema).min(1).max(500),
  })
  .strict()
  .refine(
    (value) => new Set(value.items.map((item) => item.partId)).size === value.items.length,
    { message: "Part duplikat dalam satu opname", path: ["items"] },
  );

export const opnameDecisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: optionalText(INVENTORY_TEXT_MAX),
  })
  .strict();

export const createOpnameSchema = opnameCreateSchema;

// ---------------------------------------------------------------------------
// Purchase requests
// ---------------------------------------------------------------------------

export const purchaseRequestItemSchema = z
  .object({
    partId: positiveId,
    qty: positiveQty,
    unitCost: decimalString,
    notes: optionalText(INVENTORY_TEXT_MAX),
  })
  .strict();

export const purchaseRequestCreateSchema = z
  .object({
    buildingId: positiveId,
    neededBy: optionalDate,
    notes: optionalText(2000),
    items: z.array(purchaseRequestItemSchema).min(1).max(200),
  })
  .strict()
  .refine(
    (value) => new Set(value.items.map((item) => item.partId)).size === value.items.length,
    { message: "Part duplikat dalam satu purchase request", path: ["items"] },
  );

export const purchaseRequestDecisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: optionalText(INVENTORY_TEXT_MAX),
  })
  .strict();

export const createPurchaseRequestSchema = purchaseRequestCreateSchema;

// ---------------------------------------------------------------------------
// List filters and query parsing
// ---------------------------------------------------------------------------

export const PART_SORT_FIELDS = ["code", "name", "category", "updatedAt", "createdAt"] as const;
export type PartSortField = (typeof PART_SORT_FIELDS)[number];

export type PartListFilters = {
  q?: string;
  category?: string;
  itemType?: InventoryItemType;
  active?: boolean;
  buildingId?: number;
  equipmentTypeId?: number;
  stockStatus?: StockStatus;
  sort: PartSortField;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type BalanceListFilters = {
  q?: string;
  buildingId?: number;
  category?: string;
  status?: StockStatus;
  sort: "partCode" | "qty" | "updatedAt";
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type MovementListFilters = {
  q?: string;
  type?: StockMovementType;
  status?: StockMovementStatus;
  buildingId?: number;
  partId?: number;
  refType?: string;
  from?: string;
  to?: string;
  sort: "occurredAt" | "createdAt" | "qty";
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type AdjustmentListFilters = {
  status?: StockAdjustmentStatus;
  buildingId?: number;
  page: number;
  pageSize: number;
};

export type StockCountListFilters = {
  status?: StockCountStatus;
  buildingId?: number;
  page: number;
  pageSize: number;
};

export type PurchaseRequestListFilters = {
  status?: PurchaseRequestStatus;
  buildingId?: number;
  q?: string;
  page: number;
  pageSize: number;
};

export type InventoryReportFilters = {
  from?: string;
  to?: string;
  buildingId?: number;
  category?: string;
  partId?: number;
};

export type ParsedQuery<T> =
  | { ok: true; filters: T }
  | { ok: false; code: "INVALID_INPUT"; message: string };

function parsePositiveInt(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (!/^\d+$/.test(raw) || !Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function parseEnum<T extends string>(
  raw: string | null,
  values: readonly T[],
): T | undefined | null {
  if (raw === null || raw === "") return undefined;
  return (values as readonly string[]).includes(raw) ? (raw as T) : null;
}

function parsePaging(params: URLSearchParams): {
  page: number;
  pageSize: number;
  sortOrder: "asc" | "desc";
} {
  const pageRaw = Number.parseInt(params.get("page") ?? "1", 10);
  const sizeRaw = Number.parseInt(params.get("pageSize") ?? "20", 10);
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSize = Number.isInteger(sizeRaw) && sizeRaw > 0 ? Math.min(sizeRaw, 100) : 20;
  const order = params.get("order") === "asc" ? "asc" : "desc";
  return { page, pageSize, sortOrder: order };
}

export function parsePartListQuery(params: URLSearchParams): ParsedQuery<PartListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const categoryRaw = params.get("category");
  if (categoryRaw !== null && categoryRaw.length > 80) {
    return { ok: false, code: "INVALID_INPUT", message: "category tidak valid" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const equipmentTypeId = parsePositiveInt(params.get("equipmentTypeId"));
  if (equipmentTypeId === null) {
    return { ok: false, code: "INVALID_INPUT", message: "equipmentTypeId tidak valid" };
  }
  const itemType = parseEnum(params.get("itemType"), INVENTORY_ITEM_TYPES);
  if (itemType === null) return { ok: false, code: "INVALID_INPUT", message: "itemType tidak valid" };
  const stockStatus = parseEnum(params.get("stockStatus"), STOCK_STATUSES);
  if (stockStatus === null) {
    return { ok: false, code: "INVALID_INPUT", message: "stockStatus tidak valid" };
  }
  const activeRaw = params.get("active");
  let active: boolean | undefined;
  if (activeRaw === "true") active = true;
  else if (activeRaw === "false") active = false;
  else if (activeRaw !== null && activeRaw !== "") {
    return { ok: false, code: "INVALID_INPUT", message: "active tidak valid" };
  }
  const sortRaw = params.get("sort");
  const sort = parseEnum(sortRaw, PART_SORT_FIELDS);
  if (sort === null) return { ok: false, code: "INVALID_INPUT", message: "sort tidak valid" };
  const paging = parsePaging(params);
  return {
    ok: true,
    filters: {
      ...(qRaw && qRaw.trim() ? { q: qRaw.trim() } : {}),
      ...(categoryRaw && categoryRaw.trim() ? { category: categoryRaw.trim() } : {}),
      ...(itemType ? { itemType } : {}),
      ...(active !== undefined ? { active } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(equipmentTypeId ? { equipmentTypeId } : {}),
      ...(stockStatus ? { stockStatus } : {}),
      sort: sort ?? "code",
      order: sortRaw ? paging.sortOrder : "asc",
      page: paging.page,
      pageSize: paging.pageSize,
    },
  };
}

export const parseInventoryPartListQuery = parsePartListQuery;

export function parseBalanceListQuery(params: URLSearchParams): ParsedQuery<BalanceListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const categoryRaw = params.get("category");
  if (categoryRaw !== null && categoryRaw.length > 80) {
    return { ok: false, code: "INVALID_INPUT", message: "category tidak valid" };
  }
  const status = parseEnum(params.get("status"), STOCK_STATUSES);
  if (status === null) return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  const sortRaw = params.get("sort");
  const sort = parseEnum(sortRaw, ["partCode", "qty", "updatedAt"] as const);
  if (sort === null) return { ok: false, code: "INVALID_INPUT", message: "sort tidak valid" };
  const paging = parsePaging(params);
  return {
    ok: true,
    filters: {
      ...(qRaw && qRaw.trim() ? { q: qRaw.trim() } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(categoryRaw && categoryRaw.trim() ? { category: categoryRaw.trim() } : {}),
      ...(status ? { status } : {}),
      sort: sort ?? "partCode",
      order: paging.sortOrder,
      page: paging.page,
      pageSize: paging.pageSize,
    },
  };
}

export const parseLowStockQuery = parseBalanceListQuery;

export function parseMovementListQuery(params: URLSearchParams): ParsedQuery<MovementListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const type = parseEnum(params.get("type"), STOCK_MOVEMENT_TYPES);
  if (type === null) return { ok: false, code: "INVALID_INPUT", message: "type tidak valid" };
  const status = parseEnum(params.get("status"), STOCK_MOVEMENT_STATUSES);
  if (status === null) return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const partId = parsePositiveInt(params.get("partId"));
  if (partId === null) return { ok: false, code: "INVALID_INPUT", message: "partId tidak valid" };
  const refTypeRaw = params.get("refType");
  if (refTypeRaw !== null && refTypeRaw.length > 40) {
    return { ok: false, code: "INVALID_INPUT", message: "refType tidak valid" };
  }
  const fromRaw = params.get("from");
  if (fromRaw !== null && fromRaw !== "" && !isValidDateOnly(fromRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "from tidak valid (YYYY-MM-DD)" };
  }
  const toRaw = params.get("to");
  if (toRaw !== null && toRaw !== "" && !isValidDateOnly(toRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "to tidak valid (YYYY-MM-DD)" };
  }
  const sortRaw = params.get("sort");
  const sort = parseEnum(sortRaw, ["occurredAt", "createdAt", "qty"] as const);
  if (sort === null) return { ok: false, code: "INVALID_INPUT", message: "sort tidak valid" };
  const paging = parsePaging(params);
  return {
    ok: true,
    filters: {
      ...(qRaw && qRaw.trim() ? { q: qRaw.trim() } : {}),
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(partId ? { partId } : {}),
      ...(refTypeRaw && refTypeRaw.trim() ? { refType: refTypeRaw.trim() } : {}),
      ...(fromRaw ? { from: fromRaw } : {}),
      ...(toRaw ? { to: toRaw } : {}),
      sort: sort ?? "occurredAt",
      order: paging.sortOrder,
      page: paging.page,
      pageSize: paging.pageSize,
    },
  };
}

export function parseAdjustmentListQuery(
  params: URLSearchParams,
): ParsedQuery<AdjustmentListFilters> {
  const status = parseEnum(params.get("status"), STOCK_ADJUSTMENT_STATUSES);
  if (status === null) return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const paging = parsePaging(params);
  return {
    ok: true,
    filters: {
      ...(status ? { status } : {}),
      ...(buildingId ? { buildingId } : {}),
      page: paging.page,
      pageSize: paging.pageSize,
    },
  };
}

export function parseStockCountListQuery(
  params: URLSearchParams,
): ParsedQuery<StockCountListFilters> {
  const status = parseEnum(params.get("status"), STOCK_COUNT_STATUSES);
  if (status === null) return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const paging = parsePaging(params);
  return {
    ok: true,
    filters: {
      ...(status ? { status } : {}),
      ...(buildingId ? { buildingId } : {}),
      page: paging.page,
      pageSize: paging.pageSize,
    },
  };
}

export const parseOpnameListQuery = parseStockCountListQuery;

export function parsePurchaseRequestListQuery(
  params: URLSearchParams,
): ParsedQuery<PurchaseRequestListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const status = parseEnum(params.get("status"), PURCHASE_REQUEST_STATUSES);
  if (status === null) return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const paging = parsePaging(params);
  return {
    ok: true,
    filters: {
      ...(qRaw && qRaw.trim() ? { q: qRaw.trim() } : {}),
      ...(status ? { status } : {}),
      ...(buildingId ? { buildingId } : {}),
      page: paging.page,
      pageSize: paging.pageSize,
    },
  };
}

export const parsePrListQuery = parsePurchaseRequestListQuery;

export function parseInventoryReportQuery(
  params: URLSearchParams,
): ParsedQuery<InventoryReportFilters> {
  const fromRaw = params.get("from");
  if (fromRaw !== null && fromRaw !== "" && !isValidDateOnly(fromRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "from tidak valid (YYYY-MM-DD)" };
  }
  const toRaw = params.get("to");
  if (toRaw !== null && toRaw !== "" && !isValidDateOnly(toRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "to tidak valid (YYYY-MM-DD)" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const partId = parsePositiveInt(params.get("partId"));
  if (partId === null) return { ok: false, code: "INVALID_INPUT", message: "partId tidak valid" };
  const categoryRaw = params.get("category");
  if (categoryRaw !== null && categoryRaw.length > 80) {
    return { ok: false, code: "INVALID_INPUT", message: "category tidak valid" };
  }
  return {
    ok: true,
    filters: {
      ...(fromRaw ? { from: fromRaw } : {}),
      ...(toRaw ? { to: toRaw } : {}),
      ...(buildingId ? { buildingId } : {}),
      ...(partId ? { partId } : {}),
      ...(categoryRaw && categoryRaw.trim() ? { category: categoryRaw.trim() } : {}),
    },
  };
}
