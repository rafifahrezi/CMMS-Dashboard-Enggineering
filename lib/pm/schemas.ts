import { z } from "zod";
import {
  PM_CHECKLIST_ITEM_TYPES,
  PM_FREQUENCY_TYPES,
  PM_MAINTENANCE_TYPES,
  PM_PRIORITIES,
  PM_REASON_MAX,
  PM_SCHEDULE_STATUSES,
  PM_TEMPLATE_STATUSES,
  parsePmDate,
  type PmFrequencyType,
  type PmMaintenanceType,
  type PmPriority,
  type PmScheduleStatus,
  type PmTemplateStatus,
} from "@/lib/pm/rules";

const positiveId = z.number().int().positive();

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable().optional(),
  );

const requiredText = (min: number, max: number) => z.string().trim().min(min).max(max);

const decimalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
  z
    .string()
    .trim()
    .regex(/^-?\d{1,10}(\.\d{1,4})?$/, "Nilai harus berupa angka desimal")
    .nullable()
    .optional(),
);

function validDate(value: string): boolean {
  return Number.isFinite(parsePmDate(value).getTime());
}

const dateString = z
  .string()
  .trim()
  .min(1, "Tanggal wajib diisi")
  .refine(validDate, "Tanggal tidak valid");

const updatedAtSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => Number.isFinite(new Date(value).getTime()), "updatedAt tidak valid");

// ---------------------------------------------------------------------------
// Templates and checklist items
// ---------------------------------------------------------------------------

export const templateItemSchema = z
  .object({
    title: requiredText(1, 200),
    instructions: optionalText(2000),
    itemType: z.enum(PM_CHECKLIST_ITEM_TYPES).default("PASS_FAIL"),
    isRequired: z.boolean().default(true),
    unit: optionalText(50),
    minValue: decimalString,
    maxValue: decimalString,
    expectedObservation: optionalText(500),
    safetyInstruction: optionalText(500),
  })
  .strict()
  .refine((value) => {
    if (value.minValue == null || value.maxValue == null) return true;
    return Number(value.minValue) <= Number(value.maxValue);
  }, "minValue tidak boleh lebih besar dari maxValue");

export const createTemplateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Kode minimal 2 karakter")
      .max(30)
      .transform((value) => value.toUpperCase())
      .refine((value) => /^[A-Z0-9][A-Z0-9_-]*$/.test(value), "Kode hanya huruf, angka, - dan _"),
    name: requiredText(3, 120),
    description: optionalText(2000),
    equipmentTypeId: positiveId,
    maintenanceType: z.enum(PM_MAINTENANCE_TYPES).default("PREVENTIVE"),
    priority: z.enum(PM_PRIORITIES).default("MEDIUM"),
    estimatedDuration: positiveId.nullable().optional(),
    requiresShutdown: z.boolean().optional(),
    operationalImpact: z.boolean().optional(),
    instructions: optionalText(4000),
    safetyInstructions: optionalText(4000),
    items: z.array(templateItemSchema).max(100).optional(),
  })
  .strict();

export const updateTemplateSchema = z
  .object({
    name: requiredText(3, 120).optional(),
    description: optionalText(2000),
    equipmentTypeId: positiveId.optional(),
    maintenanceType: z.enum(PM_MAINTENANCE_TYPES).optional(),
    priority: z.enum(PM_PRIORITIES).optional(),
    estimatedDuration: positiveId.nullable().optional(),
    requiresShutdown: z.boolean().optional(),
    operationalImpact: z.boolean().optional(),
    instructions: optionalText(4000),
    safetyInstructions: optionalText(4000),
    items: z.array(templateItemSchema).max(100).optional(),
    updatedAt: updatedAtSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      Object.keys(value).some((key) => key !== "updatedAt" && value[key as keyof typeof value] !== undefined),
    "Minimal satu field harus diisi",
  );

export const templateVersionSchema = z
  .object({
    updatedAt: updatedAtSchema.optional(),
  })
  .strict();

export const publishTemplateSchema = z
  .object({
    updatedAt: updatedAtSchema,
  })
  .strict();

// ---------------------------------------------------------------------------
// Schedules, reschedule and approvals
// ---------------------------------------------------------------------------

const frequencyObject = {
  frequencyType: z.enum(PM_FREQUENCY_TYPES),
  frequencyValue: positiveId.nullable().optional(),
};

export const createScheduleSchema = z
  .object({
    templateId: positiveId,
    assetId: positiveId,
    ...frequencyObject,
    nextDue: dateString,
    priority: z.enum(PM_PRIORITIES).optional(),
    requiresShutdown: z.boolean().optional(),
    operationalImpact: z.boolean().optional(),
    assignedToId: positiveId.nullable().optional(),
    reason: optionalText(PM_REASON_MAX),
  })
  .strict()
  .refine(
    (value) =>
      value.frequencyType !== "CUSTOM_DAYS" ||
      (value.frequencyValue !== null &&
        value.frequencyValue !== undefined &&
        value.frequencyValue > 0),
    { message: "frequencyValue wajib diisi untuk CUSTOM_DAYS", path: ["frequencyValue"] },
  );

export const updateScheduleSchema = z
  .object({
    frequencyType: z.enum(PM_FREQUENCY_TYPES).optional(),
    frequencyValue: positiveId.nullable().optional(),
    priority: z.enum(PM_PRIORITIES).optional(),
    requiresShutdown: z.boolean().optional(),
    operationalImpact: z.boolean().optional(),
    assignedToId: positiveId.nullable().optional(),
    reason: optionalText(PM_REASON_MAX),
    updatedAt: updatedAtSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.frequencyType !== "CUSTOM_DAYS" ||
      (value.frequencyValue !== null &&
        value.frequencyValue !== undefined &&
        value.frequencyValue > 0),
    { message: "frequencyValue wajib diisi untuk CUSTOM_DAYS", path: ["frequencyValue"] },
  )
  .refine(
    (value) =>
      value.frequencyType !== undefined ||
      value.priority !== undefined ||
      value.requiresShutdown !== undefined ||
      value.operationalImpact !== undefined ||
      value.assignedToId !== undefined,
    "Minimal satu field harus diisi",
  );

export const rescheduleSchema = z
  .object({
    nextDue: dateString,
    reason: requiredText(1, PM_REASON_MAX),
    updatedAt: updatedAtSchema,
  })
  .strict();

export const approveScheduleSchema = z
  .object({
    updatedAt: updatedAtSchema,
    note: optionalText(PM_REASON_MAX),
  })
  .strict();

export const rejectScheduleSchema = z
  .object({
    updatedAt: updatedAtSchema,
    reason: requiredText(1, PM_REASON_MAX),
  })
  .strict();

export const generateDueSchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// List/calendar query parsing
// ---------------------------------------------------------------------------

export const PM_SCHEDULE_SORT_FIELDS = ["nextDue", "createdAt", "priority", "status"] as const;
export type PmScheduleSortField = (typeof PM_SCHEDULE_SORT_FIELDS)[number];

export type PmScheduleListFilters = {
  q?: string;
  status?: PmScheduleStatus[];
  buildingId?: number;
  assetId?: number;
  templateId?: number;
  equipmentTypeId?: number;
  frequencyType?: PmFrequencyType;
  maintenanceType?: PmMaintenanceType;
  priority?: PmPriority;
  family?: string;
  overdue?: boolean;
  upcoming?: boolean;
  from?: string;
  to?: string;
  sort: PmScheduleSortField;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type PmTemplateListFilters = {
  q?: string;
  equipmentTypeId?: number;
  status?: PmTemplateStatus;
  maintenanceType?: PmMaintenanceType;
  sort: "updatedAt" | "code" | "name" | "version";
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type PmHistoryListFilters = {
  q?: string;
  buildingId?: number;
  assetId?: number;
  maintenanceType?: PmMaintenanceType;
  technicianId?: number;
  status?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
};

type ParseResult<T> = { ok: true; filters: T } | { ok: false; code: "INVALID_INPUT"; message: string };

function parsePositiveInt(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return parsed > 0 ? parsed : null;
}

function parsePage(params: URLSearchParams, defaultSize = 20): { page: number; pageSize: number } {
  const pageRaw = parsePositiveInt(params.get("page"));
  const sizeRaw = parsePositiveInt(params.get("pageSize"));
  const page = pageRaw === null || pageRaw === undefined ? 1 : Math.min(pageRaw, 100000);
  const pageSize = sizeRaw === null || sizeRaw === undefined ? defaultSize : Math.min(sizeRaw, 100);
  return { page, pageSize };
}

function validDateOnly(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const date = parsePmDate(raw);
  return Number.isFinite(date.getTime());
}

function parseBool(raw: string | null): boolean | undefined | null {
  if (raw === null || raw === "") return undefined;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return null;
}

export function parsePmTemplateListQuery(params: URLSearchParams): ParseResult<PmTemplateListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const equipmentTypeId = parsePositiveInt(params.get("equipmentTypeId"));
  if (equipmentTypeId === null) return { ok: false, code: "INVALID_INPUT", message: "equipmentTypeId tidak valid" };
  const statusRaw = params.get("status");
  let status: PmTemplateStatus | undefined;
  if (statusRaw) {
    if (!(PM_TEMPLATE_STATUSES as readonly string[]).includes(statusRaw)) {
      return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
    }
    status = statusRaw as PmTemplateStatus;
  }
  const mtRaw = params.get("maintenanceType");
  let maintenanceType: PmMaintenanceType | undefined;
  if (mtRaw) {
    if (!(PM_MAINTENANCE_TYPES as readonly string[]).includes(mtRaw)) {
      return { ok: false, code: "INVALID_INPUT", message: "maintenanceType tidak valid" };
    }
    maintenanceType = mtRaw as PmMaintenanceType;
  }
  const sortRaw = params.get("sort");
  const sort = (["updatedAt", "code", "name", "version"] as const).includes(
    sortRaw as "updatedAt" | "code" | "name" | "version",
  )
    ? (sortRaw as PmTemplateListFilters["sort"])
    : "updatedAt";
  const order = params.get("order") === "asc" ? "asc" : "desc";
  const { page, pageSize } = parsePage(params);
  return {
    ok: true,
    filters: {
      q: qRaw?.trim() || undefined,
      equipmentTypeId: equipmentTypeId ?? undefined,
      status,
      maintenanceType,
      sort,
      order,
      page,
      pageSize,
    },
  };
}

export function parsePmScheduleListQuery(params: URLSearchParams): ParseResult<PmScheduleListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const assetId = parsePositiveInt(params.get("assetId"));
  if (assetId === null) return { ok: false, code: "INVALID_INPUT", message: "assetId tidak valid" };
  const templateId = parsePositiveInt(params.get("templateId"));
  if (templateId === null) return { ok: false, code: "INVALID_INPUT", message: "templateId tidak valid" };
  const equipmentTypeId = parsePositiveInt(params.get("equipmentTypeId"));
  if (equipmentTypeId === null) {
    return { ok: false, code: "INVALID_INPUT", message: "equipmentTypeId tidak valid" };
  }

  const statusRaw = params.getAll("status").flatMap((value) => value.split(",")).filter(Boolean);
  for (const status of statusRaw) {
    if (!(PM_SCHEDULE_STATUSES as readonly string[]).includes(status)) {
      return { ok: false, code: "INVALID_INPUT", message: "status tidak valid" };
    }
  }
  const freqRaw = params.get("frequencyType");
  if (freqRaw && !(PM_FREQUENCY_TYPES as readonly string[]).includes(freqRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "frequencyType tidak valid" };
  }
  const mtRaw = params.get("maintenanceType");
  if (mtRaw && !(PM_MAINTENANCE_TYPES as readonly string[]).includes(mtRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "maintenanceType tidak valid" };
  }
  const prioRaw = params.get("priority");
  if (prioRaw && !(PM_PRIORITIES as readonly string[]).includes(prioRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "priority tidak valid" };
  }
  const overdue = parseBool(params.get("overdue"));
  if (overdue === null) return { ok: false, code: "INVALID_INPUT", message: "overdue tidak valid" };
  const upcoming = parseBool(params.get("upcoming"));
  if (upcoming === null) return { ok: false, code: "INVALID_INPUT", message: "upcoming tidak valid" };
  const from = params.get("from") || undefined;
  if (from && !validDateOnly(from)) return { ok: false, code: "INVALID_INPUT", message: "from tidak valid" };
  const to = params.get("to") || undefined;
  if (to && !validDateOnly(to)) return { ok: false, code: "INVALID_INPUT", message: "to tidak valid" };

  const sortRaw = params.get("sort");
  const sort = (PM_SCHEDULE_SORT_FIELDS as readonly string[]).includes(sortRaw ?? "")
    ? (sortRaw as PmScheduleSortField)
    : "nextDue";
  const order = params.get("order") === "desc" ? "desc" : "asc";
  const { page, pageSize } = parsePage(params);
  return {
    ok: true,
    filters: {
      q: qRaw?.trim() || undefined,
      status: statusRaw.length > 0 ? (statusRaw as PmScheduleStatus[]) : undefined,
      buildingId: buildingId ?? undefined,
      assetId: assetId ?? undefined,
      templateId: templateId ?? undefined,
      equipmentTypeId: equipmentTypeId ?? undefined,
      frequencyType: (freqRaw as PmFrequencyType) || undefined,
      maintenanceType: (mtRaw as PmMaintenanceType) || undefined,
      priority: (prioRaw as PmPriority) || undefined,
      family: params.get("family")?.trim() || undefined,
      overdue: overdue === true ? true : undefined,
      upcoming: upcoming === true ? true : undefined,
      from,
      to,
      sort,
      order,
      page,
      pageSize,
    },
  };
}

export function parsePmHistoryListQuery(params: URLSearchParams): ParseResult<PmHistoryListFilters> {
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return { ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" };
  }
  const buildingId = parsePositiveInt(params.get("buildingId"));
  if (buildingId === null) return { ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" };
  const assetId = parsePositiveInt(params.get("assetId"));
  if (assetId === null) return { ok: false, code: "INVALID_INPUT", message: "assetId tidak valid" };
  const technicianId = parsePositiveInt(params.get("technicianId"));
  if (technicianId === null) return { ok: false, code: "INVALID_INPUT", message: "technicianId tidak valid" };
  const mtRaw = params.get("maintenanceType");
  if (mtRaw && !(PM_MAINTENANCE_TYPES as readonly string[]).includes(mtRaw)) {
    return { ok: false, code: "INVALID_INPUT", message: "maintenanceType tidak valid" };
  }
  const from = params.get("from") || undefined;
  if (from && !validDateOnly(from)) return { ok: false, code: "INVALID_INPUT", message: "from tidak valid" };
  const to = params.get("to") || undefined;
  if (to && !validDateOnly(to)) return { ok: false, code: "INVALID_INPUT", message: "to tidak valid" };
  const { page, pageSize } = parsePage(params);
  return {
    ok: true,
    filters: {
      q: qRaw?.trim() || undefined,
      buildingId: buildingId ?? undefined,
      assetId: assetId ?? undefined,
      maintenanceType: (mtRaw as PmMaintenanceType) || undefined,
      technicianId: technicianId ?? undefined,
      status: params.get("status")?.trim() || undefined,
      from,
      to,
      page,
      pageSize,
    },
  };
}

export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;
export type TemplateItemInput = z.infer<typeof templateItemSchema>;
export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
export type RescheduleInput = z.infer<typeof rescheduleSchema>;
export type ApproveScheduleInput = z.infer<typeof approveScheduleSchema>;
export type RejectScheduleInput = z.infer<typeof rejectScheduleSchema>;
export type GenerateDueInput = z.infer<typeof generateDueSchema>;
