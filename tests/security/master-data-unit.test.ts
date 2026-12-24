import test from "node:test";
import assert from "node:assert/strict";

import {
  createSchemas,
  masterFiltersToSearchParams,
  parseMasterListQuery,
  updateSchemas,
} from "../../lib/master/schemas";

test("parseMasterListQuery applies defaults and validates bounds", () => {
  const defaults = parseMasterListQuery(new URLSearchParams());
  assert.equal(defaults.ok, true);
  if (defaults.ok) {
    assert.equal(defaults.filters.status, "active");
    assert.equal(defaults.filters.page, 1);
    assert.equal(defaults.filters.pageSize, 20);
  }

  const valid = parseMasterListQuery(
    new URLSearchParams("q= AHU &status=inactive&page=2&pageSize=50&buildingId=3&sort=name&order=desc"),
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.filters.q, "AHU");
    assert.equal(valid.filters.status, "inactive");
    assert.equal(valid.filters.page, 2);
    assert.equal(valid.filters.pageSize, 50);
    assert.equal(valid.filters.buildingId, 3);
    assert.equal(valid.filters.sort, "name");
    assert.equal(valid.filters.order, "desc");
    const query = masterFiltersToSearchParams(valid.filters);
    assert.equal(query.get("q"), "AHU");
    assert.equal(query.get("buildingId"), "3");
    assert.equal(query.get("pageSize"), "50");
  }

  assert.equal(parseMasterListQuery(new URLSearchParams("status=BOGUS")).ok, false);
  assert.equal(parseMasterListQuery(new URLSearchParams("pageSize=101")).ok, false);
  assert.equal(parseMasterListQuery(new URLSearchParams("buildingId=-1")).ok, false);
  assert.equal(parseMasterListQuery(new URLSearchParams("q=" + "x".repeat(101))).ok, false);
});

test("update schemas reject immutable parent fields and missing updatedAt", () => {
  const updatedAt = new Date().toISOString();
  assert.equal(
    updateSchemas.floors.safeParse({
      buildingId: 2,
      updatedAt,
    }).success,
    false,
  );
  assert.equal(
    updateSchemas.rooms.safeParse({
      floorId: 2,
      updatedAt,
    }).success,
    false,
  );
  assert.equal(updateSchemas.floors.safeParse({ name: "X" }).success, false);
  assert.equal(
    updateSchemas.floors.safeParse({ name: "X", updatedAt }).success,
    true,
  );
  assert.equal(
    updateSchemas.buildings.safeParse({ updatedAt, unknown: true }).success,
    false,
  );
});

test("create schemas enforce code format and required parents", () => {
  assert.equal(
    createSchemas.buildings.safeParse({ code: "-BAD", name: "X" }).success,
    false,
  );
  assert.equal(
    createSchemas.buildings.safeParse({ code: "BLDG-01", name: "X" }).success,
    true,
  );
  assert.equal(
    createSchemas.floors.safeParse({ code: "FL1", name: "Lantai 1" }).success,
    false,
  );
  assert.equal(
    createSchemas.floors.safeParse({
      buildingId: 1,
      code: "FL1",
      name: "Lantai 1",
    }).success,
    true,
  );
  assert.equal(
    createSchemas.rooms.safeParse({ floorId: 1, name: "Ruang", code: null }).success,
    true,
  );
});
