import { z } from "zod";
import {
  ASSET_CODE_MAX,
  ASSET_CODE_PATTERN,
  isReservedCode,
  normalizeCode,
} from "@/lib/assets/rules";

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const positiveId = z.number().int().positive();

const installationDate = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z
    .string()
    .trim()
    .refine((value) => {
      const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value);
      return Number.isFinite(time);
    }, "Tanggal instalasi tidak valid")
    .refine((value) => {
      const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value);
      return time <= Date.now();
    }, "Tanggal instalasi tidak boleh di masa depan")
    .nullable()
    .optional(),
);

const assetCodeField = z
  .string()
  .trim()
  .min(1)
  .max(ASSET_CODE_MAX)
  .regex(ASSET_CODE_PATTERN, "Kode aset hanya boleh huruf, angka, titik, garis bawah, strip")
  .refine((value) => !isReservedCode(value), "Kode aset menggunakan kata yang dicadangkan")
  .transform(normalizeCode);

const assetBodyFields = {
  assetName: requiredText(200),
  noAsset: optionalText(100),
  equipmentTypeId: positiveId,
  categoryId: positiveId,
  divisionId: positiveId,
  buildingId: positiveId,
  floorId: positiveId,
  roomId: positiveId.nullable().optional(),
  description: optionalText(2000),
  manufacturer: optionalText(100),
  model: optionalText(100),
  serialNumber: optionalText(100),
  installationDate,
};

export const createSchema = z
  .object({
    assetCode: assetCodeField,
    ...assetBodyFields,
  })
  .strict();

export const updateSchema = z
  .object({
    assetName: requiredText(200).optional(),
    noAsset: optionalText(100),
    equipmentTypeId: positiveId.optional(),
    categoryId: positiveId.optional(),
    divisionId: positiveId.optional(),
    buildingId: positiveId.optional(),
    floorId: positiveId.optional(),
    roomId: positiveId.nullable().optional(),
    description: optionalText(2000),
    manufacturer: optionalText(100),
    model: optionalText(100),
    serialNumber: optionalText(100),
    installationDate,
    updatedAt: z
      .string()
      .trim()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime()), "updatedAt tidak valid"),
  })
  .strict();

export const statusSchema = z
  .object({
    to: z.enum(["ACTIVE", "OUT_OF_SERVICE", "RETIRED"]),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const retireRequestSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const retireResolveSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const ASSET_STATUS_FILTERS = ["ACTIVE", "OUT_OF_SERVICE", "RETIRED"] as const;
export const ASSET_SORT_FIELDS = [
  "assetCode",
  "assetName",
  "noAsset",
  "installationDate",
  "status",
] as const;

export type AssetSortField = (typeof ASSET_SORT_FIELDS)[number];

export type AssetListFilters = {
  q?: string;
  buildingId?: number;
  floorId?: number;
  roomId?: number;
  categoryId?: number;
  typeId?: number;
  status?: (typeof ASSET_STATUS_FILTERS)[number];
  pendingRetire?: boolean;
  sort: AssetSortField;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type ParsedAssetListQuery =
  | { ok: true; filters: AssetListFilters }
  | { ok: false; code: "INVALID_INPUT"; message: string };

function parsePositiveInt(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseAssetListQuery(params: URLSearchParams): ParsedAssetListQuery {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const floorId = parsePositiveInt(params.get("floorId"));
  if (floorId === null) return { ok: false, code: "INVALID_INPUT", message: "floorId tidak valid" };
  const roomId = parsePositiveInt(params.get("roomId"));
  if (roomId === null) return { ok: false, code: "INVALID_INPUT", message: "roomId tidak valid" };
  const categoryId = parsePositiveInt(params.get("categoryId"));
  if (categoryId === null) return { ok: false, code: "INVALID_INPUT", message: "categoryId tidak valid" };
  const typeRaw = params.get("typeId") ?? params.get("equipmentTypeId");
  const typeId = parsePositiveInt(typeRaw);
  if (typeId === null) return { ok: false, code: "INVALID_INPUT", message: "typeId tidak valid" };

  const statusRaw = params.get("status");
  if (statusRaw !== null && statusRaw !== "" && !(ASSET_STATUS_FILTERS as readonly string[]).includes(statusRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  }
  const pendingRaw = params.get("pendingRetire");
  if (pendingRaw !== null && pendingRaw !== "" && pendingRaw !== "true" && pendingRaw !== "false") {
    return { ok: false, code: "INVALID_INPUT", message: "pendingRetire tidak valid" };
  }
  const sortRaw = params.get("sort") ?? "assetCode";
  if (!(ASSET_SORT_FIELDS as readonly string[]).includes(sortRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "sort tidak valid" };
  }
  const orderRaw = params.get("order") ?? "asc";
  if (orderRaw !== "asc" && orderRaw !== "desc") {
    return { ok: false, code: "INVALID_INPUT", message: "order tidak valid" };
  }
  const pageRaw = params.get("page");
  const page = pageRaw === null ? 1 : Number.parseInt(pageRaw, 10);
  if (!Number.isInteger(page) || page < 1) {
    return { ok: false, code: "INVALID_INPUT", message: "page tidak valid" };
  }
  const pageSizeRaw = params.get("pageSize");
  const pageSize = pageSizeRaw === null ? 20 : Number.parseInt(pageSizeRaw, 10);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "pageSize harus 1-100" };
  }

  return {
    ok: true,
    filters: {
      q: qRaw?.trim() || undefined,
      buildingId,
      floorId,
      roomId,
      categoryId,
      typeId,
      status: statusRaw && statusRaw !== "" ? (statusRaw as AssetListFilters["status"]) : undefined,
      pendingRetire: pendingRaw === "true" ? true : undefined,
      sort: sortRaw as AssetSortField,
      order: orderRaw,
      page,
      pageSize,
    },
  };
}

export function assetFiltersToSearchParams(filters: AssetListFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.buildingId) params.set("buildingId", String(filters.buildingId));
  if (filters.floorId) params.set("floorId", String(filters.floorId));
  if (filters.roomId) params.set("roomId", String(filters.roomId));
  if (filters.categoryId) params.set("categoryId", String(filters.categoryId));
  if (filters.typeId) params.set("typeId", String(filters.typeId));
  if (filters.status) params.set("status", filters.status);
  if (filters.pendingRetire) params.set("pendingRetire", "true");
  if (filters.sort !== "assetCode") params.set("sort", filters.sort);
  if (filters.order !== "asc") params.set("order", filters.order);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.pageSize !== 20) params.set("pageSize", String(filters.pageSize));
  return params;
}

export type CreateAssetInput = z.infer<typeof createSchema>;
export type UpdateAssetInput = z.infer<typeof updateSchema>;
export type StatusInput = z.infer<typeof statusSchema>;
export type RetireRequestInput = z.infer<typeof retireRequestSchema>;
export type RetireResolveInput = z.infer<typeof retireResolveSchema>;
