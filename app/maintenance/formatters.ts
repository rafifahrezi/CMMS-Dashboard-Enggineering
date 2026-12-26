import type { PmScheduleStatus, PmTemplateStatus } from "@/lib/pm/rules";

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
});

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return `${dateTimeFormatter.format(new Date(value))} WIB`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  return dateFormatter.format(new Date(value));
}

export function formatFrequency(
  type: string,
  value: number | null,
  labels: Record<string, string>,
): string {
  const base = labels[type] ?? type;
  return type === "CUSTOM_DAYS" && value ? `${base} (${value} hari)` : base;
}

export function scheduleStatusClass(status: PmScheduleStatus | string): string {
  switch (status) {
    case "ACTIVE":
      return "pm-badge pm-badge-green";
    case "PENDING_APPROVAL":
      return "pm-badge pm-badge-amber";
    case "PAUSED":
      return "pm-badge pm-badge-orange";
    case "CANCELLED":
      return "pm-badge pm-badge-slate";
    default:
      return "pm-badge pm-badge-slate";
  }
}

export function templateStatusClass(status: PmTemplateStatus | string): string {
  switch (status) {
    case "PUBLISHED":
      return "pm-badge pm-badge-green";
    case "DRAFT":
      return "pm-badge pm-badge-slate";
    case "ARCHIVED":
      return "pm-badge pm-badge-slate";
    default:
      return "pm-badge pm-badge-slate";
  }
}

export function priorityClass(priority: string): string {
  return `wr-badge wr-priority-${priority.toLowerCase()}`;
}
