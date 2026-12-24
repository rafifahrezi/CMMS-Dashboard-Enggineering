import { z } from "zod";
import type { MasterEntitySlug } from "@/lib/master/registry";

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// Seed data contains equipment-type codes up to 46 chars and room codes up to
// 32 chars, so the API accepts up to 64 chars without touching seed data.
export const MASTER_CODE_MAX = 64;

const code = z
  .string()
  .trim()
  .min(1)
  .max(MASTER_CODE_MAX)
  .regex(CODE_PATTERN, "Kode hanya boleh huruf, angka, titik, minus, underscore");

const optionalCode = z
  .string()
  .trim()
  .max(MASTER_CODE_MAX)
  .regex(CODE_PATTERN, "Kode hanya boleh huruf, angka, titik, minus, underscore")
  .nullable()
  .optional();

const name = z.string().trim().min(1).max(255);
const description = z.string().trim().max(2000).nullable().optional();
const reason = z.string().trim().max(300).optional();
const positiveId = z.number().int().positive();
const updatedAt = z
  .string()
  .trim()
  .min(1)
  .refine((value) => Number.isFinite(new Date(value).getTime()), {
    message: "updatedAt harus berupa timestamp ISO yang valid",
  });

export const createSchemas = {
  buildings: z
    .object({
      code,
      name,
      description,
    })
    .strict(),
  floors: z
    .object({
      buildingId: positiveId,
      code,
      name,
      floorOrder: z.number().int().min(-9999).max(9999).optional(),
    })
    .strict(),
  rooms: z
    .object({
      floorId: positiveId,
      code: optionalCode,
      name,
      roomType: z.string().trim().max(120).nullable().optional(),
      description,
    })
    .strict(),
  "asset-categories": z
    .object({
      code,
      name,
      description,
    })
    .strict(),
  "equipment-types": z
    .object({
      code,
      name,
      equipmentFamily: z.string().trim().max(120).nullable().optional(),
      description,
    })
    .strict(),
  divisions: z
    .object({
      code,
      name,
      description,
    })
    .strict(),
} as const;

export const updateSchemas = {
  buildings: z
    .object({
      code: code.optional(),
      name: name.optional(),
      description,
      reason,
      updatedAt,
    })
    .strict(),
  floors: z
    .object({
      code: code.optional(),
      name: name.optional(),
      floorOrder: z.number().int().min(-9999).max(9999).optional(),
      reason,
      updatedAt,
    })
    .strict(),
  rooms: z
    .object({
      code: optionalCode,
      name: name.optional(),
      roomType: z.string().trim().max(120).nullable().optional(),
      description,
      reason,
      updatedAt,
    })
    .strict(),
  "asset-categories": z
    .object({
      code: code.optional(),
      name: name.optional(),
      description,
      reason,
      updatedAt,
    })
    .strict(),
  "equipment-types": z
    .object({
      code: code.optional(),
      name: name.optional(),
      equipmentFamily: z.string().trim().max(120).nullable().optional(),
      description,
      reason,
      updatedAt,
    })
    .strict(),
  divisions: z
    .object({
      code: code.optional(),
      name: name.optional(),
      description,
      reason,
      updatedAt,
    })
    .strict(),
} as const;

export const statusSchema = z
  .object({
    isActive: z.boolean(),
    confirm: z.boolean().optional(),
    reason,
  })
  .strict();

export type CreateInput<S extends MasterEntitySlug> = z.infer<
  (typeof createSchemas)[S]
>;
export type UpdateInput<S extends MasterEntitySlug> = z.infer<
  (typeof updateSchemas)[S]
>;
export type StatusInput = z.infer<typeof statusSchema>;

export type MasterListQuery = {
  q?: string;
  status: "active" | "inactive" | "all";
  page: number;
  pageSize: number;
  buildingId?: number;
  floorId?: number;
  sort?: string;
  order?: "asc" | "desc";
};

export type ParsedListQuery =
  | { ok: true; filters: MasterListQuery }
  | { ok: false; code: "INVALID_INPUT"; message: string };

function parsePositiveInt(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseMasterListQuery(
  params: URLSearchParams,
): ParsedListQuery {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const statusRaw = params.get("status") ?? "active";
  if (statusRaw !== "active" && statusRaw !== "inactive" && statusRaw !== "all") {
    return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  }
  const pageRaw = params.get("page");
  const page = pageRaw === null ? 1 : Number.parseInt(pageRaw, 10);
  if (!Number.isInteger(page) || page < 1) {
    return { ok: false, code: "INVALID_INPUT", message: "page tidak valid" };
  }
  const pageSizeRaw = params.get("pageSize");
  const pageSize =
    pageSizeRaw === null ? 20 : Number.parseInt(pageSizeRaw, 10);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      message: "pageSize harus 1-100",
    };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) {
    return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  }
  const floorId = parsePositiveInt(params.get("floorId"));
  if (floorId === null) {
    return { ok: false, code: "INVALID_INPUT", message: "floorId tidak valid" };
  }
  const orderRaw = params.get("order");
  if (orderRaw !== null && orderRaw !== "asc" && orderRaw !== "desc") {
    return { ok: false, code: "INVALID_INPUT", message: "order tidak valid" };
  }
  const sortRaw = params.get("sort")?.trim();
  return {
    ok: true,
    filters: {
      q: qRaw?.trim() || undefined,
      status: statusRaw,
      page,
      pageSize,
      buildingId,
      floorId,
      sort: sortRaw || undefined,
      order: orderRaw ?? undefined,
    },
  };
}

export function masterFiltersToSearchParams(
  filters: MasterListQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  params.set("status", filters.status);
  if (filters.buildingId) params.set("buildingId", String(filters.buildingId));
  if (filters.floorId) params.set("floorId", String(filters.floorId));
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.order) params.set("order", filters.order);
  if (filters.pageSize !== 20) params.set("pageSize", String(filters.pageSize));
  return params;
}
