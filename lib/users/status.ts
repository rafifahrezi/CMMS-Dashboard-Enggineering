export type AccountStatus = "ACTIVE" | "INACTIVE" | "LOCKED";

export const ACCOUNT_STATUS_META: Record<
  AccountStatus,
  { label: string; className: string }
> = {
  ACTIVE: { label: "Aktif", className: "status-active" },
  INACTIVE: { label: "Nonaktif", className: "status-retired" },
  LOCKED: { label: "Terkunci", className: "status-warning" },
};

export function deriveAccountStatus(
  user: {
    isActive: boolean;
    isLocked: boolean;
    lockedUntil?: Date | null;
  },
  now: Date = new Date(),
): AccountStatus {
  if (!user.isActive) return "INACTIVE";
  if (user.isLocked) return "LOCKED";
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    return "LOCKED";
  }
  return "ACTIVE";
}
