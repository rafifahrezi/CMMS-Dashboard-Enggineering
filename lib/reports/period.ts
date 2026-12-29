import { REPORT_TIMEZONE } from "@/lib/reports/types";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: REPORT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar date (YYYY-MM-DD) in Asia/Jakarta for a UTC instant. */
export function toWibDate(date: Date): string {
  return dayFormatter.format(date);
}

export function todayJakarta(now: Date = new Date()): string {
  return toWibDate(now);
}

/** True when value is a real calendar date in YYYY-MM-DD form. */
export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** WIB local midnight of a YYYY-MM-DD date as a UTC Date. */
export function wibDayStartUtc(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - WIB_OFFSET_MS);
}

/** Inclusive [from 00:00 WIB, to+1 00:00 WIB) UTC range. */
export function periodToUtcRange(from: string, to: string): { start: Date; endExclusive: Date } {
  const start = wibDayStartUtc(from);
  const [y, m, d] = to.split("-").map(Number);
  const endExclusive = new Date(Date.UTC(y, m - 1, d + 1) - WIB_OFFSET_MS);
  return { start, endExclusive };
}

export function dayCount(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Shift a YYYY-MM-DD date by whole days (calendar math, no TZ drift). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export type Bucket = "day" | "week" | "month";

export type BucketRange = { key: string; label: string };

/** Bucket labels covering [from, to] inclusive in WIB calendar days. */
export function buildBuckets(from: string, to: string, bucket: Bucket): BucketRange[] {
  const out: BucketRange[] = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 500) {
    let end: string;
    let key: string;
    let label: string;
    if (bucket === "day") {
      end = cursor;
      key = cursor;
      label = cursor.slice(5);
    } else if (bucket === "week") {
      const [y, m, d] = cursor.split("-").map(Number);
      const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const offset = (weekday + 6) % 7; // Monday-based week
      const start = addDays(cursor, -offset);
      end = addDays(start, 6);
      key = start;
      label = `Mg ${start.slice(5)}`;
    } else {
      key = cursor.slice(0, 7);
      const [y, m] = key.split("-").map(Number);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      end = `${key}-${String(lastDay).padStart(2, "0")}`;
      label = key;
    }
    const clampedEnd = end > to ? to : end;
    out.push({ key, label });
    cursor = addDays(clampedEnd, 1);
    guard += 1;
  }
  return out;
}

export function bucketKey(date: Date, bucket: Bucket): string {
  const day = toWibDate(date);
  if (bucket === "day") return day;
  if (bucket === "month") return day.slice(0, 7);
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}
