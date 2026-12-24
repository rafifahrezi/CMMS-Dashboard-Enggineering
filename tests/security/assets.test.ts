import test from "node:test";
import assert from "node:assert/strict";
import {
  assetFilterWhere,
  assetFiltersToSearchParams,
  parseAssetFilters,
} from "../../lib/assets/where";
import type { AuthContext } from "../../lib/types/auth";

function ctx(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    sessionId: 1,
    userId: 1,
    employeeCode: "EMP-1",
    name: "Test User",
    email: "test@example.test",
    username: "test",
    role: "TECHNICIAN",
    permissions: ["asset.view"],
    globalBuildingScope: false,
    buildingIds: [1],
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
    ...overrides,
  };
}

test("asset filters parse valid URL params and ignore invalid values", () => {
  const parsed = parseAssetFilters(
    new URLSearchParams(
      "q=%20AHU%20&buildingId=1&floorId=2&roomId=3&categoryId=4&equipmentTypeId=5&status=OUT_OF_SERVICE",
    ),
  );
  assert.deepEqual(parsed, {
    q: "AHU",
    buildingId: 1,
    floorId: 2,
    roomId: 3,
    categoryId: 4,
    equipmentTypeId: 5,
    status: "OUT_OF_SERVICE",
  });

  const invalid = parseAssetFilters(
    new URLSearchParams("q=&buildingId=-1&status=BOGUS&categoryId=x"),
  );
  assert.equal(invalid.q, undefined);
  assert.equal(invalid.buildingId, undefined);
  assert.equal(invalid.status, undefined);
  assert.equal(invalid.categoryId, undefined);

  const query = assetFiltersToSearchParams(parsed);
  assert.equal(query.get("q"), "AHU");
  assert.equal(query.get("status"), "OUT_OF_SERVICE");
  assert.equal(query.get("page"), null);
});

test("assetFilterWhere keeps server scope and rejects out-of-scope building", () => {
  const scoped = ctx();
  const where = assetFilterWhere(scoped, {
    buildingId: 1,
    q: "AHU",
    status: "ACTIVE",
  });
  assert.equal(where.buildingId, 1);
  assert.equal(where.status, "ACTIVE");
  assert.ok(Array.isArray(where.OR));

  const denied = assetFilterWhere(scoped, { buildingId: 2 });
  assert.deepEqual(denied.buildingId, { in: [] });

  const global = assetFilterWhere(
    ctx({ globalBuildingScope: true, buildingIds: [] }),
    { buildingId: 2 },
  );
  assert.equal(global.buildingId, 2);

  const family = assetFilterWhere(ctx({ familyRestrictions: ["HVAC"] }), {});
  assert.deepEqual(family.equipmentType, {
    equipmentFamily: { in: ["HVAC"] },
  });
});

import {
  ASSET_CSV_COLUMNS,
  escapeCell,
  toCsv,
} from "../../lib/assets/csv";
import {
  NEXT_STATUS,
  SELECTABLE_STATUSES,
  buildAssetQrUrl,
  isReservedCode,
  normalizeCode,
} from "../../lib/assets/rules";
import {
  createSchema,
  parseAssetListQuery,
  statusSchema,
  updateSchema,
} from "../../lib/assets/schemas";
import { safeNext } from "../../lib/auth/safe-next";
import { hasPermission } from "../../lib/authorization/access-control";

test("ASSET-RULES: transitions, selectable statuses, reserved codes and QR URL", () => {
  assert.deepEqual(NEXT_STATUS.ACTIVE, ["OUT_OF_SERVICE", "RETIRED"]);
  assert.deepEqual(NEXT_STATUS.OUT_OF_SERVICE, ["ACTIVE", "RETIRED"]);
  assert.deepEqual(NEXT_STATUS.RETIRED, []);
  assert.deepEqual(SELECTABLE_STATUSES, ["ACTIVE", "OUT_OF_SERVICE"]);
  assert.equal(isReservedCode("new"), true);
  assert.equal(isReservedCode("EXPORT"), true);
  assert.equal(isReservedCode("labels"), true);
  assert.equal(isReservedCode("edit"), true);
  assert.equal(isReservedCode("AC-01"), false);
  assert.equal(normalizeCode("  ac-01 "), "AC-01");
  assert.equal(
    buildAssetQrUrl("AC/01", "https://cmms.example.test"),
    "https://cmms.example.test/assets/AC%2F01",
  );
  assert.throws(() => buildAssetQrUrl("AC-01", "  "));
});

test("ASSET-SCHEMAS: strict create/update/status rules", () => {
  const base = {
    assetCode: "ac-01",
    assetName: "Unit AC",
    equipmentTypeId: 1,
    categoryId: 1,
    divisionId: 1,
    buildingId: 1,
    floorId: 1,
  };
  assert.equal(createSchema.safeParse(base).success, true);
  assert.equal(createSchema.safeParse({ ...base, status: "RETIRED" }).success, false);
  assert.equal(createSchema.safeParse({ ...base, assetCode: "new" }).success, false);
  assert.equal(createSchema.safeParse({ ...base, assetCode: "bad code" }).success, false);
  assert.equal(
    createSchema.safeParse({ ...base, installationDate: "2999-01-01" }).success,
    false,
  );
  assert.equal(
    createSchema.safeParse({ ...base, roomId: null }).success,
    true,
  );

  const updatedAt = new Date().toISOString();
  assert.equal(
    updateSchema.safeParse({ assetName: "Baru", updatedAt }).success,
    true,
  );
  assert.equal(
    updateSchema.safeParse({ assetName: "Baru", updatedAt, assetCode: "X" }).success,
    false,
  );
  assert.equal(
    updateSchema.safeParse({ assetName: "Baru", updatedAt, status: "ACTIVE" }).success,
    false,
  );
  assert.equal(updateSchema.safeParse({ assetName: "Baru" }).success, false);

  assert.equal(
    statusSchema.safeParse({ to: "OUT_OF_SERVICE", reason: "Rusak berat" }).success,
    true,
  );
  assert.equal(
    statusSchema.safeParse({ to: "OUT_OF_SERVICE", reason: "abc" }).success,
    false,
  );
  assert.equal(
    statusSchema.safeParse({ to: "RETIRED", reason: "Sudah tidak layak", status: "X" }).success,
    false,
  );
});

test("ASSET-LIST-QUERY: validates bounds and defaults", () => {
  const defaults = parseAssetListQuery(new URLSearchParams());
  assert.equal(defaults.ok, true);
  if (defaults.ok) {
    assert.equal(defaults.filters.sort, "assetCode");
    assert.equal(defaults.filters.order, "asc");
    assert.equal(defaults.filters.page, 1);
    assert.equal(defaults.filters.pageSize, 20);
  }
  assert.equal(parseAssetListQuery(new URLSearchParams("pageSize=101")).ok, false);
  assert.equal(parseAssetListQuery(new URLSearchParams("status=BOGUS")).ok, false);
  assert.equal(parseAssetListQuery(new URLSearchParams("sort=evil")).ok, false);
  assert.equal(parseAssetListQuery(new URLSearchParams("buildingId=-1")).ok, false);
});

test("ASSET-CSV: formula injection guard, BOM and CRLF", () => {
  assert.equal(escapeCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(escapeCell("+1"), "'+1");
  assert.equal(escapeCell("-1"), "'-1");
  assert.equal(escapeCell("@cmd"), "'@cmd");
  assert.equal(escapeCell("\tcmd"), "'\tcmd");
  assert.equal(escapeCell("a,b"), '"a,b"');
  assert.equal(escapeCell('a"b'), '"a""b"');
  const csv = toCsv(ASSET_CSV_COLUMNS, [["=1", "ok"]]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes("\r\n"));
  assert.ok(csv.includes("'=1"));
});

test("SAFE-NEXT: blocks open redirects and keeps internal relative paths", () => {
  assert.equal(safeNext("//evil.com"), "/");
  assert.equal(safeNext("https://evil.com"), "/");
  assert.equal(safeNext("/\\evil"), "/");
  assert.equal(safeNext("/assets/AC-01"), "/assets/AC-01");
  assert.equal(safeNext(null), "/");
});

test("ASSET-PERMISSIONS: legacy DB asset permissions resolve to role matrix", () => {
  const legacyAdmin = ctx({
    role: "ADMIN",
    permissions: [
      "asset.view",
      "asset.create",
      "asset.update",
      "asset.import",
      "asset.export",
    ],
    globalBuildingScope: true,
    buildingIds: [],
  });
  assert.ok(hasPermission(legacyAdmin, "asset.list"));
  assert.ok(hasPermission(legacyAdmin, "asset.read"));
  assert.ok(hasPermission(legacyAdmin, "asset.write"));
  assert.ok(hasPermission(legacyAdmin, "asset.label"));
  assert.equal(hasPermission(legacyAdmin, "asset.retire"), false);

  const legacyBm = ctx({
    role: "BUILDING_MANAGER",
    permissions: ["asset.view", "asset.export"],
  });
  assert.ok(hasPermission(legacyBm, "asset.list"));
  assert.equal(hasPermission(legacyBm, "asset.write"), false);

  const legacyTech = ctx({ role: "TECHNICIAN", permissions: ["asset.view"] });
  assert.equal(hasPermission(legacyTech, "asset.list"), false);
  assert.ok(hasPermission(legacyTech, "asset.read"));

  const revoked = ctx({ role: "SUPERVISOR", permissions: [] });
  assert.equal(hasPermission(revoked, "asset.list"), false);

  const synced = ctx({ role: "ADMIN", permissions: ["asset.list"] });
  assert.equal(hasPermission(synced, "asset.write"), false);
});
