import { z } from "zod";
import {
  TITLE_MAX,
  TITLE_MIN,
  WO_PRIORITIES,
  WO_TYPES,
  type WoPriority,
  type WoType,
} from "@/lib/work-orders/rules";

const LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

export const woCreateFormSchema = z.object({
  woType: z.enum(WO_TYPES),
  assetId: z
    .number()
    .int()
    .positive()
    .nullable()
    .refine((value) => value !== null, "Aset wajib dipilih."),
  assetLabel: z.string(),
  buildingSnapshot: z.string(),
  title: z
    .string()
    .trim()
    .min(1, "Judul pekerjaan wajib diisi.")
    .max(TITLE_MAX, `Judul pekerjaan maksimal ${TITLE_MAX} karakter.`)
    .refine((value) => value.length >= TITLE_MIN, {
      message: `Judul pekerjaan minimal ${TITLE_MIN} karakter.`,
    }),
  priority: z.enum(WO_PRIORITIES),
  dueDate: z
    .string()
    .refine((value) => value === "" || LOCAL_DATETIME.test(value), "Format jatuh tempo tidak valid."),
  estimatedCost: z
    .string()
    .refine((value) => value === "" || /^\d{1,12}$/.test(value), "Estimasi biaya harus angka >= 0."),
  flags: z.object({
    isEmergency: z.boolean(),
    requiresShutdown: z.boolean(),
  }),
});

export type WoCreateFormValues = {
  woType: WoType;
  assetId: number | null;
  assetLabel: string;
  buildingSnapshot: string;
  title: string;
  priority: WoPriority;
  dueDate: string;
  estimatedCost: string;
  flags: { isEmergency: boolean; requiresShutdown: boolean };
};
export type WoCreateFormErrors = Partial<Record<keyof WoCreateFormValues, string>>;

/** Payload accepted by POST /api/work-orders (createSchema is strict). */
export type WoCreateApiPayload = {
  type: WoType;
  assetId: number;
  title: string;
  priority: WoPriority;
  dueAt: string | null;
  estimatedCost: string | null;
  requiresShutdown: boolean;
  isEmergency: boolean;
};

export function emptyWoCreateForm(): WoCreateFormValues {
  return {
    woType: "CM",
    assetId: null,
    assetLabel: "",
    buildingSnapshot: "",
    title: "",
    priority: "MEDIUM",
    dueDate: "",
    estimatedCost: "",
    flags: { isEmergency: false, requiresShutdown: false },
  };
}

export function formErrorsFromZod(error: z.ZodError): WoCreateFormErrors {
  const errors: WoCreateFormErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in errors)) {
      errors[key as keyof WoCreateFormValues] = issue.message;
    }
  }
  return errors;
}

/** Keep only digits, drop leading zeros, cap to 12 digits (backend MONEY_PATTERN). */
export function sanitizeRupiah(raw: string): string {
  return raw
    .replace(/\D/g, "")
    .slice(0, 12)
    .replace(/^0+(?=\d)/, "");
}

export function formatRupiah(digits: string): string {
  if (digits === "") return "";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Build an ISO-8601 timestamp whose wall clock is WIB (UTC+7). */
export function wibToIso(local: string): string | null {
  const match = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "00"] = match;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}+07:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Preview label in Indonesian, e.g. "29 Des 2026, 17:00 WIB". */
export function formatWibLabel(local: string): string {
  const match = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return "";
  const [, year, month, day, hour, minute] = match;
  const monthLabel = MONTHS[Number(month) - 1];
  if (!monthLabel) return "";
  return `${Number(day)} ${monthLabel} ${year}, ${hour}:${minute} WIB`;
}

/**
 * Map form values to the strict createSchema payload. Building is not sent:
 * the server derives buildingId from the selected asset (security boundary).
 */
export function buildWoCreatePayload(values: WoCreateFormValues): WoCreateApiPayload {
  if (values.assetId === null) throw new Error("assetId wajib dipilih");
  return {
    type: values.woType,
    assetId: values.assetId,
    title: values.title.trim(),
    priority: values.priority,
    dueAt: wibToIso(values.dueDate),
    estimatedCost: values.estimatedCost === "" ? null : values.estimatedCost,
    requiresShutdown: values.flags.requiresShutdown,
    isEmergency: values.flags.isEmergency,
  };
}
