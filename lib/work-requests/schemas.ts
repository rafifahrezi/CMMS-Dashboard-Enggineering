import { z } from "zod";
import {
  CORRECTION_REASON_MIN,
  DECISION_NOTE_MAX,
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  LOCATION_NOTE_MAX,
  WR_PRIORITIES,
  WR_STATUSES,
  type WrPriority,
  type WrStatus,
} from "@/lib/work-requests/rules";

const positiveId = z.number().int().positive();
const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );

export const createSchema = z
  .object({
    buildingId: positiveId,
    floorId: positiveId,
    roomId: positiveId.nullable().optional(),
    assetId: positiveId.nullable().optional(),
    locationNote: optionalText(LOCATION_NOTE_MAX),
    description: z.string().trim().min(DESCRIPTION_MIN).max(DESCRIPTION_MAX),
    priority: z.enum(WR_PRIORITIES).default("MEDIUM"),
  })
  .strict();

export const updateSchema = z
  .object({
    buildingId: positiveId.optional(),
    floorId: positiveId.optional(),
    roomId: positiveId.nullable().optional(),
    assetId: positiveId.nullable().optional(),
    locationNote: optionalText(LOCATION_NOTE_MAX),
    description: z.string().trim().min(DESCRIPTION_MIN).max(DESCRIPTION_MAX).optional(),
    priority: z.enum(WR_PRIORITIES).optional(),
    updatedAt: z
      .string()
      .trim()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime()), "updatedAt tidak valid"),
    correctionReason: z.string().trim().min(CORRECTION_REASON_MIN).max(500).optional(),
  })
  .strict();

export const approveSchema = z
  .object({
    note: optionalText(DECISION_NOTE_MAX),
    priority: z.enum(WR_PRIORITIES).optional(),
  })
  .strict();

export const rejectSchema = z
  .object({
    reason: z.string().trim().min(5).max(DECISION_NOTE_MAX),
  })
  .strict();

export const mergeSchema = z
  .object({
    targetId: positiveId,
    note: optionalText(DECISION_NOTE_MAX),
  })
  .strict();

export const linkAssetSchema = z
  .object({
    assetId: positiveId.nullable(),
  })
  .strict();

export const WR_SORT_FIELDS = ["createdAt", "priority", "status"] as const;
export type WrSortField = (typeof WR_SORT_FIELDS)[number];

export type WrListFilters = {
  q?: string;
  status?: WrStatus;
  priority?: WrPriority;
  buildingId?: number;
  floorId?: number;
  roomId?: number;
  assetId?: number;
  mine?: boolean;
  from?: string;
  to?: string;
  sort: WrSortField;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type ParsedWrListQuery =
  | { ok: true; filters: WrListFilters }
  | { ok: false; code: "INVALID_INPUT"; message: string };

function parsePositiveInt(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function isValidDateOnly(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const date = new Date(`${raw}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw;
}

export function parseWrListQuery(params: URLSearchParams): ParsedWrListQuery {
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
  const assetId = parsePositiveInt(params.get("assetId"));
  if (assetId === null) return { ok: false, code: "INVALID_INPUT", message: "assetId tidak valid" };

  const statusRaw = params.get("status");
  if (statusRaw !== null && statusRaw !== "" && !(WR_STATUSES as readonly string[]).includes(statusRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
  }
  const priorityRaw = params.get("priority");
  if (
    priorityRaw !== null &&
    priorityRaw !== "" &&
    !(WR_PRIORITIES as readonly string[]).includes(priorityRaw)
  ) {
    return { ok: false, code: "INVALID_INPUT", message: "priority tidak valid" };
  }

  const mineRaw = params.get("mine");
  if (mineRaw !== null && mineRaw !== "" && mineRaw !== "true" && mineRaw !== "false") {
    return { ok: false, code: "INVALID_INPUT", message: "mine tidak valid" };
  }

  const fromRaw = params.get("from");
  if (fromRaw !== null && fromRaw !== "" && !isValidDateOnly(fromRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "from tidak valid (YYYY-MM-DD)" };
  }
  const toRaw = params.get("to");
  if (toRaw !== null && toRaw !== "" && !isValidDateOnly(toRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "to tidak valid (YYYY-MM-DD)" };
  }

  const sortRaw = params.get("sort") ?? "createdAt";
  if (!(WR_SORT_FIELDS as readonly string[]).includes(sortRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "sort tidak valid" };
  }
  const orderRaw = params.get("order") ?? "desc";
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
      status: statusRaw && statusRaw !== "" ? (statusRaw as WrStatus) : undefined,
      priority: priorityRaw && priorityRaw !== "" ? (priorityRaw as WrPriority) : undefined,
      buildingId,
      floorId,
      roomId,
      assetId,
      mine: mineRaw === "true" ? true : undefined,
      from: fromRaw && fromRaw !== "" ? fromRaw : undefined,
      to: toRaw && toRaw !== "" ? toRaw : undefined,
      sort: sortRaw as WrSortField,
      order: orderRaw,
      page,
      pageSize,
    },
  };
}

export function wrFiltersToSearchParams(filters: WrListFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.buildingId) params.set("buildingId", String(filters.buildingId));
  if (filters.floorId) params.set("floorId", String(filters.floorId));
  if (filters.roomId) params.set("roomId", String(filters.roomId));
  if (filters.assetId) params.set("assetId", String(filters.assetId));
  if (filters.mine) params.set("mine", "true");
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.sort !== "createdAt") params.set("sort", filters.sort);
  if (filters.order !== "desc") params.set("order", filters.order);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.pageSize !== 20) params.set("pageSize", String(filters.pageSize));
  return params;
}

export type CreateWrInput = z.infer<typeof createSchema>;
export type UpdateWrInput = z.infer<typeof updateSchema>;
export type ApproveWrInput = z.infer<typeof approveSchema>;
export type RejectWrInput = z.infer<typeof rejectSchema>;
export type MergeWrInput = z.infer<typeof mergeSchema>;
export type LinkAssetInput = z.infer<typeof linkAssetSchema>;
