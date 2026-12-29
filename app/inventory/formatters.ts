export const WIB_TIMEZONE = "Asia/Jakarta";

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIMEZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB_TIMEZONE,
  dateStyle: "medium",
});

const numberFormatter = new Intl.NumberFormat("id-ID");

export function formatWibDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return `${dateTimeFormatter.format(date)} WIB`;
}

export function formatWibDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return `${dateFormatter.format(date)} WIB`;
}

export function formatQty(value: number): string {
  return numberFormatter.format(value);
}

export function formatRupiah(value: string | null | undefined): string {
  if (!value) return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function stockStatusClass(status: string): string {
  if (status === "OUT_OF_STOCK") return "inv-badge inv-badge-danger";
  if (status === "LOW_STOCK") return "inv-badge inv-badge-warning";
  return "inv-badge inv-badge-success";
}

export function movementTypeClass(type: string): string {
  if (type === "IN") return "inv-badge inv-badge-success";
  if (type === "OUT") return "inv-badge inv-badge-info";
  return "inv-badge inv-badge-warning";
}

export function statusClass(status: string): string {
  if (["APPROVED", "POSTED", "FULFILLED", "ACTIVE"].includes(status)) {
    return "inv-badge inv-badge-success";
  }
  if (["REJECTED", "CANCELLED"].includes(status)) return "inv-badge inv-badge-danger";
  if (["PENDING", "SUBMITTED", "PENDING_APPROVAL", "DRAFT"].includes(status)) {
    return "inv-badge inv-badge-warning";
  }
  return "inv-badge inv-badge-info";
}
