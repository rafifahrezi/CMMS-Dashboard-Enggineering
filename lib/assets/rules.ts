export const NEXT_STATUS: Record<
  "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED",
  readonly ("ACTIVE" | "OUT_OF_SERVICE" | "RETIRED")[]
> = {
  ACTIVE: ["OUT_OF_SERVICE", "RETIRED"],
  OUT_OF_SERVICE: ["ACTIVE", "RETIRED"],
  RETIRED: [],
};

/** Shared contract for WR/WO/PM modules: RETIRED and REJECTED assets are never selectable. */
export const SELECTABLE_STATUSES = ["ACTIVE", "OUT_OF_SERVICE"] as const;

export const RESERVED_CODES = ["new", "export", "labels", "edit"] as const;

export const ASSET_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const ASSET_CODE_MAX = 50;

export function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}

export function isReservedCode(value: string): boolean {
  return (RESERVED_CODES as readonly string[]).includes(value.trim().toLowerCase());
}

export function isValidAssetCode(value: string): boolean {
  return value.length > 0 && value.length <= ASSET_CODE_MAX && ASSET_CODE_PATTERN.test(value);
}

export function buildAssetQrUrl(code: string, appUrl: string): string {
  if (!appUrl.trim()) throw new Error("APP_URL is required to build asset QR URLs");
  return new URL(`/assets/${encodeURIComponent(code)}`, appUrl).toString();
}
