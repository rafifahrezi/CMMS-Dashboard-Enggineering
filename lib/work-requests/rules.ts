// Work Request rules and constants
import type { Prisma } from "@/generated/prisma/client";

export type WrStatus = "NEW" | "APPROVED" | "REJECTED" | "MERGED" | "CONVERTED";
export type WrPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export const WR_STATUSES = ["NEW", "APPROVED", "REJECTED", "MERGED", "CONVERTED"] as const;
export const WR_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export const STATUS_LABELS: Record<WrStatus, string> = {
  NEW: "Baru",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  MERGED: "Digabung",
  CONVERTED: "Dikonversi ke WO",
};

export const PRIORITY_LABELS: Record<WrPriority, string> = {
  LOW: "Rendah",
  MEDIUM: "Sedang",
  HIGH: "Tinggi",
  CRITICAL: "Kritis",
};

/** Statuses that can be linked to an asset */
export const SELECTABLE_STATUSES: WrStatus[] = ["NEW", "APPROVED"];

/** Terminal statuses that cannot be modified */
export const LOCKED_STATUSES: WrStatus[] = ["REJECTED", "MERGED", "CONVERTED"];

/** Priority sort order (higher = more urgent) */
export const PRIORITY_SORT: Record<WrPriority, number> = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  CRITICAL: 3,
};

/** Valid status transitions */
export const NEXT_STATUS: Record<WrStatus, readonly WrStatus[]> = {
  NEW: ["APPROVED", "REJECTED", "MERGED"],
  APPROVED: ["REJECTED", "CONVERTED"],
  REJECTED: [],
  MERGED: [],
  CONVERTED: [],
};

/** Generate human-readable WR number from ID */
export function wrNumber(id: number): string {
  return `WR-${String(id).padStart(6, "0")}`;
}

/** Parse WR number back to ID (for reverse lookup if needed) */
export function parseWrNumber(value: string): number | null {
  const match = value.match(/^WR-(\d{6,})$/);
  return match ? parseInt(match[1], 10) : null;
}

// Attachment constraints
export const MAX_ATTACHMENTS_PER_WR = 5;
export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CONTENT_LENGTH = 6 * 1024 * 1024; // 6 MB (proxy limit)

// Allowed MIME types (JPEG, PNG, WEBP only)
export const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

// Magic bytes for image validation
export const MAGIC_BYTES: Record<typeof ALLOWED_MIME_TYPES[number], number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/webp": [0x52, 0x49, 0x46, 0x46], // "RIFF" + will check "WEBP" at offset 8
};

// Field length limits
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 2000;
export const LOCATION_NOTE_MAX = 200;
export const DECISION_NOTE_MAX = 500;
export const CORRECTION_REASON_MIN = 5;

/** Validation for description length */
export function isValidDescription(value: string): boolean {
  return value.trim().length >= DESCRIPTION_MIN && value.length <= DESCRIPTION_MAX;
}

/** Build Prisma where for selectable assets */
export function selectableAssetWhere(buildingId: number): Prisma.AssetWhereInput {
  return {
    status: { in: ["ACTIVE", "OUT_OF_SERVICE"] },
    buildingId,
  };
}