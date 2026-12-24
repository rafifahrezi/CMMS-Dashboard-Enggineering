export const ASSET_CSV_COLUMNS = [
  "asset_code",
  "no_asset",
  "asset_name",
  "building",
  "floor",
  "room",
  "category",
  "equipment_type",
  "equipment_family",
  "division",
  "status",
  "manufacturer",
  "model",
  "serial_number",
  "installation_date",
] as const;

export function escapeCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(headers: readonly string[], rows: readonly unknown[][]): string {
  const lines = [headers.map(escapeCell).join(","), ...rows.map((row) => row.map(escapeCell).join(","))];
  return `\uFEFF${lines.join("\r\n")}`;
}
