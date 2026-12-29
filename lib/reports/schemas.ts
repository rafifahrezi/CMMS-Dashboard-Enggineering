import { z } from "zod";
import { dayCount, isValidDateOnly, buildBuckets } from "@/lib/reports/period";
import type { ReportFilters } from "@/lib/reports/types";

const MAX_RANGE_DAYS = 366;
const MAX_BUCKETS = 400;

const dateField = z
  .string()
  .trim()
  .refine((value) => isValidDateOnly(value), "Tanggal harus berformat YYYY-MM-DD dan valid");

const intString = (min: number, max: number) =>
  z.preprocess(
    (value) => {
      if (typeof value === "string" && value.trim() === "") return undefined;
      if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
      return value;
    },
    z.number().int().min(min).max(max).optional(),
  );

const buildingIdField = z.preprocess(
  (value) => {
    if (value === "ALL") return "ALL";
    if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
    return value;
  },
  z.union([z.literal("ALL"), z.number().int().positive()]),
);

const bucketField = z.enum(["day", "week", "month"]).default("month");

export const baseReportSchema = z
  .object({
    from: dateField,
    to: dateField,
    buildingId: buildingIdField,
    floorId: intString(1, Number.MAX_SAFE_INTEGER),
    categoryId: intString(1, Number.MAX_SAFE_INTEGER),
    typeId: intString(1, Number.MAX_SAFE_INTEGER),
    bucket: bucketField,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!isValidDateOnly(value.from) || !isValidDateOnly(value.to)) return;
    if (value.from > value.to) {
      ctx.addIssue({ code: "custom", message: "Tanggal awal tidak boleh setelah tanggal akhir", path: ["from"] });
      return;
    }
    const days = dayCount(value.from, value.to);
    if (days > MAX_RANGE_DAYS) {
      ctx.addIssue({ code: "custom", message: `Rentang periode maksimal ${MAX_RANGE_DAYS} hari`, path: ["to"] });
      return;
    }
    if (value.floorId !== undefined && value.buildingId === "ALL") {
      ctx.addIssue({ code: "custom", message: "Filter lantai membutuhkan gedung tertentu", path: ["floorId"] });
    }
    const buckets = buildBuckets(value.from, value.to, value.bucket);
    if (buckets.length > MAX_BUCKETS) {
      ctx.addIssue({ code: "custom", message: `Jumlah bucket maksimal ${MAX_BUCKETS}`, path: ["bucket"] });
    }
  });

export const repeatFailuresSchema = baseReportSchema
  .extend({ minCount: intString(2, 20).default(3) })
  .strict();

export const costReportSchema = baseReportSchema
  .extend({ top: intString(1, 100).default(20) })
  .strict();

export const inventoryReportSchema = baseReportSchema
  .extend({
    partId: intString(1, Number.MAX_SAFE_INTEGER),
    partCategory: z.string().trim().max(80).optional(),
  })
  .strict();

export type BaseReportQuery = z.infer<typeof baseReportSchema>;
export type RepeatFailuresQuery = z.infer<typeof repeatFailuresSchema>;
export type CostReportQuery = z.infer<typeof costReportSchema>;
export type InventoryReportQuery = z.infer<typeof inventoryReportSchema>;

/** Parse URLSearchParams against a strict report schema. Unknown keys are rejected. */
export function parseReportQuery<T extends z.ZodType>(
  schema: T,
  searchParams: URLSearchParams,
): { ok: true; filters: ReportFilters & Record<string, unknown> } | { ok: false; message: string } {
  const raw: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    if (key in raw) {
      return { ok: false, message: `Parameter duplikat: ${key}` };
    }
    raw[key] = value;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const path = first?.path?.join(".") ?? "";
    return { ok: false, message: `${first?.message ?? "Parameter tidak valid"}${path ? ` (${path})` : ""}` };
  }
  return { ok: true, filters: parsed.data as ReportFilters & Record<string, unknown> };
}

export function defaultReportRange(today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  return { from: first, to: today };
}

export function previousMonthRange(today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const prefix = `${py}-${String(pm).padStart(2, "0")}`;
  return { from: `${prefix}-01`, to: `${prefix}-${String(lastDay).padStart(2, "0")}` };
}
