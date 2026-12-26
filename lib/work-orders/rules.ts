// Work Order rules and constants

export const WO_TYPES = ["PM", "CM", "INSPECTION"] as const;
export type WoType = (typeof WO_TYPES)[number];

export const WO_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type WoPriority = (typeof WO_PRIORITIES)[number];

export const WO_STATUSES = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "WAITING_PART",
  "DONE",
  "VERIFIED",
  "CLOSED",
  "CANCELLED",
] as const;
export type WoStatus = (typeof WO_STATUSES)[number];

export const APPROVAL_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type WoApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const WO_PHOTO_KINDS = ["BEFORE", "AFTER", "OTHER"] as const;
export type WoPhotoKind = (typeof WO_PHOTO_KINDS)[number];

export const APPROVAL_ROLES = ["BUILDING_MANAGER", "CHIEF"] as const;
export type WoApprovalRole = (typeof APPROVAL_ROLES)[number];

export const OPEN_STATUSES: readonly WoStatus[] = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "WAITING_PART",
  "DONE",
  "VERIFIED",
];

export const EDITABLE_PLANNER_STATUSES: readonly WoStatus[] = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "WAITING_PART",
];

export const ASSIGNABLE_STATUSES: readonly WoStatus[] = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
  "WAITING_PART",
];

export const EXECUTION_STATUSES: readonly WoStatus[] = [
  "IN_PROGRESS",
  "WAITING_PART",
];

export const TERMINAL_STATUSES: readonly WoStatus[] = ["CLOSED", "CANCELLED"];

export type WoTransitionRule = {
  from: WoStatus;
  to: WoStatus;
  perm: string;
  actor: "any" | "assignee" | "assignee_or_planner" | "verifier";
  guards: readonly ("reason" | "approval_unless_emergency" | "completion" | "approval_always")[];
};

/**
 * Single source of truth for Work Order status transitions.
 * OPEN -> ASSIGNED is performed through assignWo(), never the transition route.
 */
export const TRANSITIONS: readonly WoTransitionRule[] = [
  {
    from: "ASSIGNED",
    to: "IN_PROGRESS",
    perm: "wo:execute",
    actor: "assignee",
    guards: ["approval_unless_emergency"],
  },
  {
    from: "IN_PROGRESS",
    to: "WAITING_PART",
    perm: "wo:execute",
    actor: "assignee_or_planner",
    guards: ["reason"],
  },
  {
    from: "WAITING_PART",
    to: "IN_PROGRESS",
    perm: "wo:execute",
    actor: "assignee_or_planner",
    guards: [],
  },
  {
    from: "IN_PROGRESS",
    to: "DONE",
    perm: "wo:execute",
    actor: "assignee",
    guards: ["completion"],
  },
  {
    from: "DONE",
    to: "VERIFIED",
    perm: "wo:verify",
    actor: "verifier",
    guards: [],
  },
  {
    from: "DONE",
    to: "IN_PROGRESS",
    perm: "wo:verify",
    actor: "any",
    guards: ["reason"],
  },
  {
    from: "VERIFIED",
    to: "CLOSED",
    perm: "wo:close",
    actor: "any",
    guards: ["approval_always"],
  },
  {
    from: "OPEN",
    to: "CANCELLED",
    perm: "wo:cancel",
    actor: "any",
    guards: ["reason"],
  },
  {
    from: "ASSIGNED",
    to: "CANCELLED",
    perm: "wo:cancel",
    actor: "any",
    guards: ["reason"],
  },
  {
    from: "IN_PROGRESS",
    to: "CANCELLED",
    perm: "wo:cancel-any",
    actor: "any",
    guards: ["reason"],
  },
  {
    from: "WAITING_PART",
    to: "CANCELLED",
    perm: "wo:cancel-any",
    actor: "any",
    guards: ["reason"],
  },
] as const;

export function findTransition(
  from: WoStatus,
  to: WoStatus,
): WoTransitionRule | undefined {
  return TRANSITIONS.find((rule) => rule.from === from && rule.to === to);
}

export const PHOTO_RULES: Record<WoType, readonly WoPhotoKind[]> = {
  PM: ["BEFORE", "AFTER"],
  CM: ["BEFORE", "AFTER"],
  INSPECTION: [],
};

export const STATUS_LABELS: Record<WoStatus, string> = {
  OPEN: "Open",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In Progress",
  WAITING_PART: "Waiting Part",
  DONE: "Menunggu Verifikasi",
  VERIFIED: "Terverifikasi",
  CLOSED: "Closed",
  CANCELLED: "Dibatalkan",
};

export const TYPE_LABELS: Record<WoType, string> = {
  PM: "Preventive",
  CM: "Corrective",
  INSPECTION: "Inspeksi",
};

export const PRIORITY_LABELS: Record<WoPriority, string> = {
  LOW: "Rendah",
  MEDIUM: "Sedang",
  HIGH: "Tinggi",
  CRITICAL: "Kritis",
};

export function woNumber(id: number): string {
  return `WO-${String(id).padStart(6, "0")}`;
}

export function parseWoNumber(value: string): number | null {
  const match = value.trim().match(/^WO-(\d{1,10})$/i);
  if (!match) return null;
  const id = Number.parseInt(match[1], 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Attachment limits
export const MAX_ATTACHMENTS_PER_WO = 20;
export const MAX_ATTACHMENTS_BY_KIND: Record<WoPhotoKind, number> = {
  BEFORE: 5,
  AFTER: 5,
  OTHER: 10,
};
export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CONTENT_LENGTH = 6 * 1024 * 1024; // 6 MB (proxy limit)

// Field length limits
export const TITLE_MIN = 3;
export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 2000;
export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const CORRECTION_REASON_MIN = 5;
export const COMPLETION_NOTE_MIN = 10;
export const COMPLETION_NOTE_MAX = 2000;
export const TASK_DESCRIPTION_MAX = 500;
export const MAX_TASKS_PER_WO = 50;

// Money: decimal string up to 12 digits before comma and 2 after
export const MONEY_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
