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
