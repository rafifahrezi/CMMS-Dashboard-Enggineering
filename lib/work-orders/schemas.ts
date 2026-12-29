import { z } from "zod";
import {
  APPROVAL_ROLES,
  COMPLETION_NOTE_MAX,
  CORRECTION_REASON_MIN,
  DESCRIPTION_MAX,
  MAX_TASKS_PER_WO,
  MONEY_PATTERN,
  REASON_MAX,
  TASK_DESCRIPTION_MAX,
  TITLE_MAX,
  TITLE_MIN,
  WO_PHOTO_KINDS,
  WO_PRIORITIES,
  WO_STATUSES,
  WO_TYPES,
  type WoPriority,
  type WoStatus,
  type WoType,
} from "@/lib/work-orders/rules";

const positiveId = z.number().int().positive();

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );

const requiredText = (min: number, max: number) =>
  z.string().trim().min(min).max(max);

const moneyString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z
    .string()
    .trim()
    .regex(MONEY_PATTERN, "Biaya harus berupa string desimal non-negatif")
    .nullable()
    .optional(),
);

const dateString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z
    .string()
    .trim()
    .refine((value) => Number.isFinite(new Date(value).getTime()), "Tanggal tidak valid")
    .nullable()
    .optional(),
);

const taskSchema = z
  .object({
    description: requiredText(1, TASK_DESCRIPTION_MAX),
    isRequired: z.boolean().default(true),
  })
  .strict();

export const createSchema = z
  .object({
    type: z.enum(WO_TYPES),
    assetId: positiveId,
    title: requiredText(TITLE_MIN, TITLE_MAX),
    description: optionalText(DESCRIPTION_MAX),
    priority: z.enum(WO_PRIORITIES).default("MEDIUM"),
    dueAt: dateString,
    estimatedCost: moneyString,
    requiresShutdown: z.boolean().optional(),
    isEmergency: z.boolean().optional(),
    assigneeId: positiveId.nullable().optional(),
    tasks: z.array(taskSchema).max(MAX_TASKS_PER_WO).optional(),
  })
  .strict();

export const updateSchema = z
  .object({
    title: requiredText(TITLE_MIN, TITLE_MAX).optional(),
    description: optionalText(DESCRIPTION_MAX),
    priority: z.enum(WO_PRIORITIES).optional(),
    dueAt: dateString,
    estimatedCost: moneyString,
    requiresShutdown: z.boolean().optional(),
    isEmergency: z.boolean().optional(),
    updatedAt: z
      .string()
      .trim()
      .min(1)
      .refine((value) => Number.isFinite(new Date(value).getTime()), "updatedAt tidak valid"),
  })
  .strict();

export const correctSchema = z
  .object({
    title: requiredText(TITLE_MIN, TITLE_MAX).optional(),
    description: optionalText(DESCRIPTION_MAX),
    priority: z.enum(WO_PRIORITIES).optional(),
    dueAt: dateString,
    estimatedCost: moneyString,
    actualCost: moneyString,
    requiresShutdown: z.boolean().optional(),
    isEmergency: z.boolean().optional(),
    completionNote: optionalText(COMPLETION_NOTE_MAX),
    correctionReason: requiredText(CORRECTION_REASON_MIN, REASON_MAX),
  })
  .strict();

export const convertSchema = z
  .object({
    assetId: positiveId.nullable().optional(),
    type: z.enum(WO_TYPES).optional(),
    title: requiredText(TITLE_MIN, TITLE_MAX).optional(),
    description: optionalText(DESCRIPTION_MAX),
    priority: z.enum(WO_PRIORITIES).optional(),
    dueAt: dateString,
    estimatedCost: moneyString,
    requiresShutdown: z.boolean().optional(),
    isEmergency: z.boolean().optional(),
    assigneeId: positiveId.nullable().optional(),
    tasks: z.array(taskSchema).max(MAX_TASKS_PER_WO).optional(),
  })
  .strict();

export const transitionSchema = z
  .object({
    to: z.enum(WO_STATUSES),
    reason: optionalText(REASON_MAX),
    completionNote: optionalText(COMPLETION_NOTE_MAX),
  })
  .strict();

export const assignSchema = z.object({ assigneeId: positiveId }).strict();

export const approvalDecisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: optionalText(500),
  })
  .strict();

export const approvalRoleSchema = z.enum(APPROVAL_ROLES);

export const taskCreateSchema = z
  .object({
    description: requiredText(1, TASK_DESCRIPTION_MAX),
    isRequired: z.boolean().optional(),
  })
  .strict();

export const taskUpdateSchema = z
  .object({
    description: requiredText(1, TASK_DESCRIPTION_MAX).optional(),
    isRequired: z.boolean().optional(),
    isDone: z.boolean().optional(),
    note: optionalText(500),
  })
  .strict()
  .refine(
    (value) =>
      value.description !== undefined ||
      value.isRequired !== undefined ||
      value.isDone !== undefined ||
      value.note !== undefined,
    "Minimal satu field harus diisi",
  );

export const photoKindSchema = z.enum(WO_PHOTO_KINDS);

export const WO_SORT_FIELDS = ["dueAt", "createdAt", "priority", "status"] as const;
export type WoSortField = (typeof WO_SORT_FIELDS)[number];

export type WoListFilters = {
  q?: string;
  status?: WoStatus[];
  type?: WoType;
  priority?: WoPriority;
  buildingId?: number;
  assetId?: number;
  assigneeId?: number;
  mine?: boolean;
  overdue?: boolean;
  awaitingMyApproval?: boolean;
  from?: string;
  to?: string;
  sort: WoSortField;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type ParsedWoListQuery =
  | { ok: true; filters: WoListFilters }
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

export function parseWoListQuery(params: URLSearchParams): ParsedWoListQuery {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const assetId = parsePositiveInt(params.get("assetId"));
  if (assetId === null) return { ok: false, code: "INVALID_INPUT", message: "assetId tidak valid" };
  const assigneeId = parsePositiveInt(params.get("assigneeId"));
  if (assigneeId === null) return { ok: false, code: "INVALID_INPUT", message: "assigneeId tidak valid" };

  const statusRaw = params.getAll("status").flatMap((value) => value.split(",")).filter(Boolean);
  for (const status of statusRaw) {
    if (!(WO_STATUSES as readonly string[]).includes(status)) {
      return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
    }
  }
  const typeRaw = params.get("type");
  if (typeRaw !== null && typeRaw !== "" && !(WO_TYPES as readonly string[]).includes(typeRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "type tidak valid" };
  }
  const priorityRaw = params.get("priority");
  if (
    priorityRaw !== null &&
    priorityRaw !== "" &&
    !(WO_PRIORITIES as readonly string[]).includes(priorityRaw)
  ) {
    return { ok: false, code: "INVALID_INPUT", message: "priority tidak valid" };
  }

  const parseBool = (name: string): boolean | undefined | null => {
    const raw = params.get(name);
    if (raw === null || raw === "") return undefined;
    if (raw === "true") return true;
    if (raw === "false") return undefined;
    return null;
  };
  const mine = parseBool("mine");
  if (mine === null) return { ok: false, code: "INVALID_INPUT", message: "mine tidak valid" };
  const overdue = parseBool("overdue");
  if (overdue === null) return { ok: false, code: "INVALID_INPUT", message: "overdue tidak valid" };
  const awaitingMyApproval = parseBool("awaitingMyApproval");
  if (awaitingMyApproval === null) {
    return { ok: false, code: "INVALID_INPUT", message: "awaitingMyApproval tidak valid" };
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
  if (!(WO_SORT_FIELDS as readonly string[]).includes(sortRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "sort tidak valid" };
  }
  const orderRaw = params.get("order") ?? "desc";
  if (orderRaw !== "asc" && orderRaw !== "desc") {
    return { ok: false, code: "INVALID_INPUT", message: "order tidak valid" };
  }

  const pageRaw = params.get("page");
  const page = pageRaw === null || pageRaw === "" ? 1 : Number.parseInt(pageRaw, 10);
  if (!Number.isInteger(page) || page < 1) {
    return { ok: false, code: "INVALID_INPUT", message: "page tidak valid" };
  }
  const pageSizeRaw = params.get("pageSize");
  const pageSize = pageSizeRaw === null || pageSizeRaw === "" ? 20 : Number.parseInt(pageSizeRaw, 10);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "pageSize harus 1-100" };
  }

  return {
    ok: true,
    filters: {
      q: qRaw?.trim() || undefined,
      status: statusRaw.length > 0 ? (statusRaw as WoStatus[]) : undefined,
      type: typeRaw && typeRaw !== "" ? (typeRaw as WoType) : undefined,
      priority: priorityRaw && priorityRaw !== "" ? (priorityRaw as WoPriority) : undefined,
      buildingId,
      assetId,
      assigneeId,
      mine: mine === true ? true : undefined,
      overdue: overdue === true ? true : undefined,
      awaitingMyApproval: awaitingMyApproval === true ? true : undefined,
      from: fromRaw && fromRaw !== "" ? fromRaw : undefined,
      to: toRaw && toRaw !== "" ? toRaw : undefined,
      sort: sortRaw as WoSortField,
      order: orderRaw,
      page,
      pageSize,
    },
  };
}

export function woFiltersToSearchParams(filters: WoListFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status && filters.status.length > 0) {
    params.set("status", filters.status.join(","));
  }
  if (filters.type) params.set("type", filters.type);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.buildingId) params.set("buildingId", String(filters.buildingId));
  if (filters.assetId) params.set("assetId", String(filters.assetId));
  if (filters.assigneeId) params.set("assigneeId", String(filters.assigneeId));
  if (filters.mine) params.set("mine", "true");
  if (filters.overdue) params.set("overdue", "true");
  if (filters.awaitingMyApproval) params.set("awaitingMyApproval", "true");
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.sort !== "createdAt") params.set("sort", filters.sort);
  if (filters.order !== "desc") params.set("order", filters.order);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.pageSize !== 20) params.set("pageSize", String(filters.pageSize));
  return params;
}

export type CreateWoInput = z.infer<typeof createSchema>;
export type UpdateWoInput = z.infer<typeof updateSchema>;
export type CorrectWoInput = z.infer<typeof correctSchema>;
export type ConvertWoInput = z.infer<typeof convertSchema>;
export type TransitionInput = z.infer<typeof transitionSchema>;
export type AssignWoInput = z.infer<typeof assignSchema>;
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;

export const woPartCreateSchema = z
  .object({
    partId: positiveId,
    qty: z.number().int().min(1).max(1_000_000_000),
  })
  .strict();

export const woPartUpdateSchema = z
  .object({
    qty: z.number().int().min(1).max(1_000_000_000),
  })
  .strict();
