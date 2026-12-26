// PM rules and constants

export const PM_MAINTENANCE_TYPES = [
  "PREVENTIVE",
  "CORRECTIVE",
  "PREDICTIVE",
  "INSPECTION",
  "CALIBRATION",
  "OVERHAUL",
] as const;
export type PmMaintenanceType = (typeof PM_MAINTENANCE_TYPES)[number];

export const PM_MAINTENANCE_TYPE_LABELS: Record<PmMaintenanceType, string> = {
  PREVENTIVE: "Preventive",
  CORRECTIVE: "Corrective",
  PREDICTIVE: "Predictive",
  INSPECTION: "Inspection",
  CALIBRATION: "Calibration",
  OVERHAUL: "Overhaul",
};

export const PM_FREQUENCY_TYPES = [
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "YEARLY",
  "CUSTOM_DAYS",
] as const;
export type PmFrequencyType = (typeof PM_FREQUENCY_TYPES)[number];

export const PM_FREQUENCY_LABELS: Record<PmFrequencyType, string> = {
  DAILY: "Harian",
  WEEKLY: "Mingguan",
  MONTHLY: "Bulanan",
  QUARTERLY: "Triwulanan",
  YEARLY: "Tahunan",
  CUSTOM_DAYS: "Custom (hari)",
};

export const PM_TEMPLATE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type PmTemplateStatus = (typeof PM_TEMPLATE_STATUSES)[number];

export const PM_TEMPLATE_STATUS_LABELS: Record<PmTemplateStatus, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  ARCHIVED: "Archived",
};

export const PM_CHECKLIST_ITEM_TYPES = ["PASS_FAIL", "NUMERIC", "TEXT", "PHOTO"] as const;
export type PmChecklistItemType = (typeof PM_CHECKLIST_ITEM_TYPES)[number];

export const PM_CHECKLIST_ITEM_TYPE_LABELS: Record<PmChecklistItemType, string> = {
  PASS_FAIL: "Pass / Fail",
  NUMERIC: "Numeric Measurement",
  TEXT: "Text Observation",
  PHOTO: "Photo Documentation",
};

export const PM_SCHEDULE_STATUSES = [
  "ACTIVE",
  "PENDING_APPROVAL",
  "PAUSED",
  "CANCELLED",
] as const;
export type PmScheduleStatus = (typeof PM_SCHEDULE_STATUSES)[number];

export const PM_SCHEDULE_STATUS_LABELS: Record<PmScheduleStatus, string> = {
  ACTIVE: "Active",
  PENDING_APPROVAL: "Pending Approval",
  PAUSED: "Suspended",
  CANCELLED: "Cancelled",
};

export const PM_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type PmPriority = (typeof PM_PRIORITIES)[number];

export const PM_PRIORITY_LABELS: Record<PmPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
};

export const PM_REASON_MAX = 500;

/** Parse a date-only string as WIB midnight; full ISO timestamps are kept as-is. */
export function parsePmDate(value: string): Date {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00.000+07:00`);
  }
  return new Date(trimmed);
}

/** Advance a due date by one interval. WIB midnight stays WIB midnight. */
export function addFrequency(
  base: Date,
  type: PmFrequencyType,
  value: number | null | undefined,
): Date {
  const next = new Date(base.getTime());
  switch (type) {
    case "DAILY":
      next.setUTCDate(next.getUTCDate() + 1);
      break;
    case "WEEKLY":
      next.setUTCDate(next.getUTCDate() + 7);
      break;
    case "MONTHLY":
      next.setUTCMonth(next.getUTCMonth() + 1);
      break;
    case "QUARTERLY":
      next.setUTCMonth(next.getUTCMonth() + 3);
      break;
    case "YEARLY":
      next.setUTCFullYear(next.getUTCFullYear() + 1);
      break;
    case "CUSTOM_DAYS": {
      const days = value ?? 0;
      if (!Number.isInteger(days) || days <= 0) {
        throw new Error("frequencyValue wajib > 0 untuk CUSTOM_DAYS");
      }
      next.setUTCDate(next.getUTCDate() + days);
      break;
    }
  }
  return next;
}

export function normalizeFrequencyValue(
  type: PmFrequencyType,
  value: number | null | undefined,
): number | null {
  if (type !== "CUSTOM_DAYS") return null;
  if (value === null || value === undefined || !Number.isInteger(value) || value <= 0) {
    throw new Error("frequencyValue wajib > 0 untuk CUSTOM_DAYS");
  }
  return value;
}

export function scheduleNumber(id: number): string {
  return `PM-${String(id).padStart(6, "0")}`;
}

export function parsePmId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}
