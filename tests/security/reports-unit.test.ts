import test from "node:test";
import assert from "node:assert/strict";

import type { AuthContext } from "../../lib/types/auth";
import { ROLE_PERMISSIONS, type RoleCode } from "../../lib/authorization/permissions";
import { mean, median, p90, percentile, rate, round2, hoursBetween } from "../../lib/reports/stats";
import {
  addDays,
  addMonths,
  bucketKey,
  buildBuckets,
  dayCount,
  isValidDateOnly,
  periodToUtcRange,
  todayJakarta,
  toWibDate,
  wibDayStartUtc,
} from "../../lib/reports/period";
import {
  baseReportSchema,
  costReportSchema,
  parseReportQuery,
  repeatFailuresSchema,
} from "../../lib/reports/schemas";
import {
  REPORT_ENTRIES,
  canRunReport,
  getReportEntry,
  listReportCatalog,
} from "../../lib/reports/registry";
import {
  ReportError,
  boundedRows,
  reportErrorResponse,
  reportGuardError,
  statusFor,
} from "../../lib/reports/runner";
import { REPORT_DEFINITION_VERSION } from "../../lib/reports/types";
import { escapeCell, toCsv } from "../../lib/csv";

function ctx(role: RoleCode, permissions: string[] = [...ROLE_PERMISSIONS[role]]): AuthContext {
  return {
    sessionId: 1,
    userId: 10,
    employeeCode: "EMP-10",
    name: "Test",
    email: "test@example.test",
    username: "test",
    role,
    permissions,
    globalBuildingScope: role === "ADMIN" || role === "CHIEF",
    buildingIds: role === "ADMIN" || role === "CHIEF" ? [] : [1],
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

test("REPORT-UNIT-001: stats handle empty, single, and even lists", () => {
  assert.equal(mean([]), null);
  assert.equal(mean([2, 4, 6]), 4);
  assert.equal(median([]), null);
  assert.equal(median([5]), 5);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(p90([1, 2, 3, 4]), 3.7);
  assert.equal(percentile([10, 20], 0), 10);
  assert.equal(percentile([10, 20], 1), 20);
  assert.equal(rate(1, 0), null);
  assert.equal(rate(0, 0), null);
  assert.equal(rate(1, 4), 25);
  assert.equal(rate(1, 3), 33.33);
  assert.equal(round2(null), null);
  assert.equal(round2(1.006), 1.01);
  assert.equal(hoursBetween(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T01:30:00Z")), 1.5);
  assert.equal(hoursBetween(null, new Date()), null);
});

test("REPORT-UNIT-002: WIB date conversion and period boundaries", () => {
  assert.equal(isValidDateOnly("2026-02-28"), true);
  assert.equal(isValidDateOnly("2026-02-29"), false);
  assert.equal(isValidDateOnly("2024-02-29"), true);
  assert.equal(isValidDateOnly("2026-13-01"), false);
  assert.equal(toWibDate(new Date("2026-01-31T17:30:00Z")), "2026-02-01");
  assert.equal(todayJakarta(new Date("2026-01-31T16:59:59Z")), "2026-01-31");
  assert.equal(wibDayStartUtc("2026-01-31").toISOString(), "2026-01-30T17:00:00.000Z");
  const range = periodToUtcRange("2026-01-31", "2026-01-31");
  assert.equal(range.start.toISOString(), "2026-01-30T17:00:00.000Z");
  assert.equal(range.endExclusive.toISOString(), "2026-01-31T17:00:00.000Z");
  assert.equal(dayCount("2026-01-01", "2026-01-01"), 1);
  assert.equal(dayCount("2024-01-01", "2024-12-31"), 366);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
});

test("REPORT-UNIT-003: buckets in day/week/month stay within period", () => {
  const days = buildBuckets("2026-01-01", "2026-01-05", "day");
  assert.deepEqual(days.map((b) => b.key), [
    "2026-01-01",
    "2026-01-02",
    "2026-01-03",
    "2026-01-04",
    "2026-01-05",
  ]);
  const months = buildBuckets("2026-01-15", "2026-03-02", "month");
  assert.deepEqual(months.map((b) => b.key), ["2026-01", "2026-02", "2026-03"]);
  const weeks = buildBuckets("2026-01-01", "2026-01-20", "week");
  assert.equal(weeks[0].key, "2025-12-29");
  assert.equal(weeks[weeks.length - 1].key, "2026-01-19");
  assert.equal(bucketKey(new Date("2026-01-04T16:30:00Z"), "day"), "2026-01-04");
  assert.equal(bucketKey(new Date("2026-01-04T17:30:00Z"), "day"), "2026-01-05");
  assert.equal(bucketKey(new Date("2026-01-04T17:30:00Z"), "month"), "2026-01");
});

test("REPORT-UNIT-004: base schema enforces date range, building, floor, and strict keys", () => {
  const valid = new URLSearchParams({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL" });
  assert.equal(baseReportSchema.safeParse(Object.fromEntries(valid)).success, true);
  const parse = (params: Record<string, string>) =>
    parseReportQuery(baseReportSchema, new URLSearchParams(params));
  assert.equal(parse({ from: "2026-02-01", to: "2026-01-01", buildingId: "ALL" }).ok, false);
  assert.equal(parse({ from: "2024-01-01", to: "2025-01-01", buildingId: "ALL" }).ok, false);
  assert.equal(parse({ from: "2024-01-01", to: "2024-12-31", buildingId: "ALL" }).ok, true);
  assert.equal(parse({ from: "2026-02-30", to: "2026-03-01", buildingId: "ALL" }).ok, false);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "0" }).ok, false);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "1", floorId: "2" }).ok, true);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", floorId: "2" }).ok, false);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", buildingIds: "1" }).ok, false);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", userId: "1" }).ok, false);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", scope: "ALL" }).ok, false);
  assert.equal(parse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", bucket: "year" }).ok, false);
  const duplicate = parseReportQuery(
    baseReportSchema,
    new URLSearchParams("from=2026-01-01&from=2026-01-02&to=2026-01-31&buildingId=ALL"),
  );
  assert.equal(duplicate.ok, false);
});

test("REPORT-UNIT-005: report-specific params enforce minCount and top", () => {
  const rf = repeatFailuresSchema.safeParse({
    from: "2026-01-01",
    to: "2026-01-31",
    buildingId: "ALL",
    bucket: "month",
    minCount: 2,
  });
  assert.equal(rf.success, true);
  assert.equal(repeatFailuresSchema.safeParse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", minCount: 1 }).success, false);
  assert.equal(repeatFailuresSchema.safeParse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", minCount: 21 }).success, false);
  assert.equal(costReportSchema.safeParse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", top: 100 }).success, true);
  assert.equal(costReportSchema.safeParse({ from: "2026-01-01", to: "2026-01-31", buildingId: "ALL", top: 101 }).success, false);
  assert.equal(parseReportQuery(costReportSchema, new URLSearchParams("from=2026-01-01&to=2026-01-31&buildingId=ALL&top=abc")).ok, false);
});

test("REPORT-UNIT-006: catalog respects report:* and source permissions", () => {
  const adminKeys = listReportCatalog(ctx("ADMIN")).map((item) => item.key);
  assert.deepEqual(adminKeys, [
    "assets-summary",
    "wr-summary",
    "wo-summary",
    "wo-backlog",
    "wo-times",
    "pm-compliance",
    "pm-overdue",
    "cost",
    "repeat-failures",
    "performance",
    "inventory-movements",
    "inventory-critical",
  ]);
  const techKeys = listReportCatalog(ctx("TECHNICIAN")).map((item) => item.key);
  assert.deepEqual(techKeys, ["performance"]);

  const noCost = ctx(
    "SUPERVISOR",
    ROLE_PERMISSIONS.SUPERVISOR.filter((code) => code !== "wo:cost-read"),
  );
  assert.equal(listReportCatalog(noCost).some((item) => item.key === "cost"), false);
  assert.equal(canRunReport(noCost, getReportEntry("cost")!), false);

  const noInv = ctx(
    "SUPERVISOR",
    ROLE_PERMISSIONS.SUPERVISOR.filter((code) => code !== "inv:read"),
  );
  assert.equal(listReportCatalog(noInv).some((item) => item.key.startsWith("inventory-")), false);

  const legacyOnly = ctx("ADMIN", ["report.view", "report.export"]);
  assert.deepEqual(listReportCatalog(legacyOnly), []);
  assert.equal(getReportEntry("does-not-exist"), undefined);
});

test("REPORT-UNIT-007: CSV export escapes formula cells and adds BOM", () => {
  const csv = toCsv(
    ["a", "b"],
    [
      ["=1+2", "+SUM(A1)"],
      ["-3", "@cmd"],
      ["\tlead", "normal"],
    ],
  );
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes("'=1+2,'+SUM(A1)"));
  assert.ok(csv.includes("'-3,'@cmd"));
  assert.ok(csv.includes("'\tlead,normal"));
  assert.equal(escapeCell('a,"b"'), '"a,""b"""');
});

test("REPORT-UNIT-008: report errors map to 401/403/404/422/503 with consistent shape", async () => {
  assert.equal(statusFor("UNAUTHENTICATED"), 401);
  assert.equal(statusFor("FORBIDDEN"), 403);
  assert.equal(statusFor("NOT_FOUND"), 404);
  assert.equal(statusFor("INVALID_INPUT"), 422);
  assert.equal(statusFor("TOO_MANY_ROWS"), 422);
  assert.equal(statusFor("REPORT_TIMEOUT"), 503);

  const timeout = reportErrorResponse(new ReportError("REPORT_TIMEOUT", "persempit periode"));
  assert.equal(timeout.status, 503);
  assert.equal(timeout.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await timeout.json(), {
    error: { code: "REPORT_TIMEOUT", message: "persempit periode" },
  });

  const unauthorized = reportGuardError(new Response(null, { status: 401 }));
  assert.equal(unauthorized.status, 401);
  const unauthorizedBody = (await unauthorized.json()) as { error: { code: string; message: string } };
  assert.equal(unauthorizedBody.error.code, "UNAUTHENTICATED");

  const forbidden = reportGuardError(new Response(null, { status: 403 }));
  assert.equal(forbidden.status, 403);
  assert.equal(((await forbidden.json()) as { error: { code: string } }).error.code, "FORBIDDEN");
});

test("REPORT-UNIT-009: bounded rows rejects more than 50,000 rows", async () => {
  const tooMany = Array.from({ length: 50_001 }, () => 0);
  await assert.rejects(
    () => boundedRows(Promise.resolve(tooMany)),
    (error: unknown) =>
      error instanceof ReportError && error.code === "TOO_MANY_ROWS" && error.status === 422,
  );
  assert.equal((await boundedRows(Promise.resolve([1, 2]))).length, 2);
});

test("REPORT-UNIT-010: every report entry has definitions and needs", () => {
  assert.ok(REPORT_DEFINITION_VERSION.length > 0);
  for (const entry of REPORT_ENTRIES) {
    assert.ok(Object.keys(entry.definitions).length > 0, `${entry.key} definitions`);
    assert.ok(entry.needs.length > 0, `${entry.key} needs`);
  }
});
