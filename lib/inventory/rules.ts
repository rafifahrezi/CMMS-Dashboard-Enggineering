// Inventory domain constants, labels, and WIB date helpers.

export const INVENTORY_ITEM_TYPES = [
  "SPARE_PART",
  "CONSUMABLE",
  "TOOL",
  "MATERIAL",
  "OTHER",
] as const;
export type InventoryItemType = (typeof INVENTORY_ITEM_TYPES)[number];

export const INVENTORY_ITEM_TYPE_LABELS: Record<InventoryItemType, string> = {
  SPARE_PART: "Spare Part",
  CONSUMABLE: "Consumable",
  TOOL: "Tool",
  MATERIAL: "Material",
  OTHER: "Lainnya",
};

export const STOCK_MOVEMENT_TYPES = ["IN", "OUT", "ADJUST"] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const STOCK_MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  IN: "Penerimaan",
  OUT: "Pengeluaran",
  ADJUST: "Penyesuaian",
};

export const STOCK_MOVEMENT_STATUSES = ["PENDING", "POSTED", "REJECTED"] as const;
export type StockMovementStatus = (typeof STOCK_MOVEMENT_STATUSES)[number];

export const STOCK_MOVEMENT_STATUS_LABELS: Record<StockMovementStatus, string> = {
  PENDING: "Pending",
  POSTED: "Posted",
  REJECTED: "Ditolak",
};

export const STOCK_ADJUSTMENT_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type StockAdjustmentStatus = (typeof STOCK_ADJUSTMENT_STATUSES)[number];

export const STOCK_ADJUSTMENT_STATUS_LABELS: Record<StockAdjustmentStatus, string> = {
  PENDING: "Menunggu Persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
};

export const PURCHASE_REQUEST_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "FULFILLED",
  "CANCELLED",
] as const;
export type PurchaseRequestStatus = (typeof PURCHASE_REQUEST_STATUSES)[number];

export const PURCHASE_REQUEST_STATUS_LABELS: Record<PurchaseRequestStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Diajukan",
  PENDING_APPROVAL: "Menunggu Persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  FULFILLED: "Terpenuhi",
  CANCELLED: "Dibatalkan",
};

export const STOCK_COUNT_STATUSES = ["SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type StockCountStatus = (typeof STOCK_COUNT_STATUSES)[number];

export const STOCK_COUNT_STATUS_LABELS: Record<StockCountStatus, string> = {
  SUBMITTED: "Menunggu Persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan",
};

export const STOCK_STATUSES = ["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  IN_STOCK: "In Stock",
  LOW_STOCK: "Low Stock",
  OUT_OF_STOCK: "Out of Stock",
};

export function stockStatus(qty: number, minStock: number): StockStatus {
  if (qty <= 0) return "OUT_OF_STOCK";
  if (qty < minStock) return "LOW_STOCK";
  return "IN_STOCK";
}

export function inventoryId(prefix: "ADJ" | "PR" | "OPN" | "RCV", id: number): string {
  return `${prefix}-${String(id).padStart(6, "0")}`;
}

export function parseInventoryId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function jakartaStart(date: string): Date {
  return new Date(`${date}T00:00:00.000+07:00`);
}

export function jakartaEndExclusive(date: string): Date {
  return new Date(jakartaStart(date).getTime() + 24 * 60 * 60 * 1000);
}

export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const INVENTORY_REASON_MIN = 5;
export const INVENTORY_TEXT_MAX = 500;
