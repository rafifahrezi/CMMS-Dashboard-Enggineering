import "dotenv/config";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../lib/prisma";
import {
  ROLE_PERMISSIONS,
  type RoleCode,
} from "../../lib/authorization/permissions";
import type { AuthContext } from "../../lib/types/auth";
import {
  changeStatus,
  createAsset,
  exportRows,
  getAssetByCode,
  getAssetHistory,
  listAssets,
  requestRetire,
  resolveRetire,
  updateAsset,
} from "../../lib/assets/service";
import type {
  AssetListFilters,
  CreateAssetInput,
} from "../../lib/assets/schemas";
import { safeNext } from "../../lib/auth/safe-next";

const dbUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
const isTestDb = /(?:^|[/:])engineer_pu_test(?:\?|$)/.test(dbUrl);
const skip = !isTestDb;

const tag = `AST${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

type Fixtures = {
  buildingA: { id: number };
  buildingB: { id: number };
  floorA1: { id: number };
  floorA2: { id: number };
  floorB1: { id: number };
  roomA1R: { id: number };
  roomA2R: { id: number };
  roomB1R: { id: number };
  roomA1Inactive: { id: number };
  floorAInactive: { id: number };
  roomAInactiveR: { id: number };
  buildingInactive: { id: number };
  floorInactiveBldg: { id: number };
  roomInactiveBldgR: { id: number };
  categoryA: { id: number };
  typeA: { id: number };
  divisionA: { id: number };
  categoryInactive: { id: number };
  typeInactive: { id: number };
  divisionInactive: { id: number };
};

let fx: Fixtures;
const userIds: Record<RoleCode, number> = {
  ADMIN: 0,
  CHIEF: 0,
  BUILDING_MANAGER: 0,
  SUPERVISOR: 0,
  TECHNICIAN: 0,
};

function makeCtx(role: RoleCode, buildingIds: number[]): AuthContext {
  return {
    sessionId: 0,
    userId: userIds[role],
    employeeCode: `${role}-${tag}`,
    name: `${role} Fixture`,
    email: `${role.toLowerCase()}@example.test`,
    username: `${role.toLowerCase()}-fixture`,
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    globalBuildingScope: role === "ADMIN" || role === "CHIEF",
    buildingIds,
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

const defaultFilters: AssetListFilters = {
  sort: "assetCode",
  order: "asc",
  page: 1,
  pageSize: 20,
};

function payload(
  code: string,
  overrides: Partial<CreateAssetInput> = {},
): CreateAssetInput {
  return {
    assetCode: code,
    assetName: `Asset ${code}`,
    noAsset: `NO-${code}`,
    equipmentTypeId: fx.typeA.id,
    categoryId: fx.categoryA.id,
    divisionId: fx.divisionA.id,
    buildingId: fx.buildingA.id,
    floorId: fx.floorA1.id,
    roomId: fx.roomA1R.id,
    ...overrides,
  };
}

async function createOk(ctx: AuthContext, code: string, overrides: Partial<CreateAssetInput> = {}) {
  const result = await createAsset(ctx, payload(code, overrides));
  assert.equal(result.ok, true, `expected create ${code} to succeed: ${JSON.stringify(!result.ok ? result : "")}`);
  if (!result.ok) throw new Error("create failed");
  return result.data;
}

before(async () => {
  if (!isTestDb) return;
  for (const role of Object.keys(userIds) as RoleCode[]) {
    const user = await prisma.user.findFirst({
      where: { role: { code: role }, isActive: true },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    if (!user) throw new Error(`missing seeded user for role ${role}`);
    userIds[role] = user.id;
  }

  const buildingA = await prisma.building.create({
    data: { buildingCode: `${tag}-BA`, buildingName: `Building A ${tag}` },
  });
  const buildingB = await prisma.building.create({
    data: { buildingCode: `${tag}-BB`, buildingName: `Building B ${tag}` },
  });
  const buildingInactive = await prisma.building.create({
    data: { buildingCode: `${tag}-BI`, buildingName: `Building Inactive ${tag}`, status: false },
  });
  const floorA1 = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${tag}-FA1`, floorName: `Floor A1 ${tag}` },
  });
  const floorA2 = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${tag}-FA2`, floorName: `Floor A2 ${tag}` },
  });
  const floorB1 = await prisma.floor.create({
    data: { buildingId: buildingB.id, floorCode: `${tag}-FB1`, floorName: `Floor B1 ${tag}` },
  });
  const floorAInactive = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${tag}-FAI`, floorName: `Floor Inactive ${tag}`, status: false },
  });
  const floorInactiveBldg = await prisma.floor.create({
    data: { buildingId: buildingInactive.id, floorCode: `${tag}-FIB`, floorName: `Floor Inactive Bldg ${tag}` },
  });
  const roomA1R = await prisma.room.create({
    data: { floorId: floorA1.id, roomCode: `${tag}-RA1`, roomName: `Room A1 ${tag}` },
  });
  const roomA2R = await prisma.room.create({
    data: { floorId: floorA2.id, roomCode: `${tag}-RA2`, roomName: `Room A2 ${tag}` },
  });
  const roomB1R = await prisma.room.create({
    data: { floorId: floorB1.id, roomCode: `${tag}-RB1`, roomName: `Room B1 ${tag}` },
  });
  const roomA1Inactive = await prisma.room.create({
    data: { floorId: floorA1.id, roomCode: `${tag}-RA1I`, roomName: `Room Inactive ${tag}`, status: false },
  });
  const roomAInactiveR = await prisma.room.create({
    data: { floorId: floorAInactive.id, roomCode: `${tag}-RAIR`, roomName: `Room On Inactive Floor ${tag}` },
  });
  const roomInactiveBldgR = await prisma.room.create({
    data: { floorId: floorInactiveBldg.id, roomCode: `${tag}-RIBR`, roomName: `Room Inactive Bldg ${tag}` },
  });
  const categoryA = await prisma.assetCategory.create({
    data: { categoryCode: `${tag}-CA`, categoryName: `Category A ${tag}` },
  });
  const typeA = await prisma.equipmentType.create({
    data: { equipmentTypeCode: `${tag}-TA`, equipmentTypeName: `Type A ${tag}`, equipmentFamily: "TEST_FAMILY" },
  });
  const divisionA = await prisma.division.create({
    data: { divisionCode: `${tag}-DA`, divisionName: `Division A ${tag}` },
  });
  const categoryInactive = await prisma.assetCategory.create({
    data: { categoryCode: `${tag}-CI`, categoryName: `Category Inactive ${tag}`, isActive: false },
  });
  const typeInactive = await prisma.equipmentType.create({
    data: { equipmentTypeCode: `${tag}-TI`, equipmentTypeName: `Type Inactive ${tag}`, isActive: false },
  });
  const divisionInactive = await prisma.division.create({
    data: { divisionCode: `${tag}-DI`, divisionName: `Division Inactive ${tag}`, isActive: false },
  });

  fx = {
    buildingA, buildingB, floorA1, floorA2, floorB1, roomA1R, roomA2R, roomB1R,
    roomA1Inactive, floorAInactive, roomAInactiveR, buildingInactive,
    floorInactiveBldg, roomInactiveBldgR, categoryA, typeA, divisionA,
    categoryInactive, typeInactive, divisionInactive,
  };
});

after(async () => {
  if (!isTestDb || !fx) return;
  const assets = await prisma.asset.findMany({
    where: { assetCode: { startsWith: tag } },
    select: { id: true },
  });
  if (assets.length > 0) {
    const ids = assets.map((row) => String(row.id));
    await prisma.auditLog.deleteMany({
      where: { entityType: "assets", entityId: { in: ids } },
    });
  }
  await prisma.asset.deleteMany({ where: { assetCode: { startsWith: tag } } });
  await prisma.room.deleteMany({ where: { roomCode: { startsWith: tag } } });
  await prisma.floor.deleteMany({ where: { floorCode: { startsWith: tag } } });
  await prisma.building.deleteMany({ where: { buildingCode: { startsWith: tag } } });
  await prisma.assetCategory.deleteMany({ where: { categoryCode: { startsWith: tag } } });
  await prisma.equipmentType.deleteMany({ where: { equipmentTypeCode: { startsWith: tag } } });
  await prisma.division.deleteMany({ where: { divisionCode: { startsWith: tag } } });
  await prisma.$disconnect();
});

test("ASSET-01 scope: supervisor out-of-scope read/update/status => 404", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  const asset = await createOk(admin, `${tag}-SCOPE-B`, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
  });

  const read = await getAssetByCode(sup, asset.assetCode);
  assert.equal(read.ok, false);
  if (!read.ok) assert.equal(read.code, "NOT_FOUND");

  const update = await updateAsset(sup, asset.assetCode, {
    assetName: "Hijack",
    updatedAt: asset.updatedAt,
  });
  assert.equal(update.ok, false);
  if (!update.ok) assert.equal(update.code, "NOT_FOUND");

  const status = await changeStatus(sup, asset.assetCode, {
    to: "OUT_OF_SERVICE",
    reason: "Uji scope",
  });
  assert.equal(status.ok, false);
  if (!status.ok) assert.equal(status.code, "NOT_FOUND");
});

test("ASSET-02 scope: supervisor create outside scope => 403", { skip }, async () => {
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  const code = `${tag}-SCOPE-C`;
  const result = await createAsset(sup, payload(code, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
  }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "FORBIDDEN");
  const row = await prisma.asset.findFirst({ where: { assetCode: code } });
  assert.equal(row, null);
});

test("ASSET-03 scope: list filter building outside scope => empty", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  await createOk(admin, `${tag}-FILT-A`);
  await createOk(admin, `${tag}-FILT-B`, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
  });
  const result = await listAssets(sup, {
    ...defaultFilters,
    buildingId: fx.buildingB.id,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.total, 0);
    assert.equal(result.data.rows.length, 0);
  }
});

test("ASSET-04 technician: no list, scoped detail without audit fields, other building 404", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const tech = makeCtx("TECHNICIAN", [fx.buildingA.id]);
  const assetA = await createOk(admin, `${tag}-TECH-A`);
  const assetB = await createOk(admin, `${tag}-TECH-B`, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
  });

  const list = await listAssets(tech, defaultFilters);
  assert.equal(list.ok, false);
  if (!list.ok) assert.equal(list.code, "FORBIDDEN");

  const own = await getAssetByCode(tech, assetA.assetCode);
  assert.equal(own.ok, true);
  if (own.ok) {
    assert.equal("createdBy" in own.data, false);
    assert.equal("updatedBy" in own.data, false);
    assert.equal("retireRequestedBy" in own.data, false);
    assert.equal("retireRequestReason" in own.data, false);
    assert.equal("retireRequestedAt" in own.data, false);
  }

  const other = await getAssetByCode(tech, assetB.assetCode);
  assert.equal(other.ok, false);
  if (!other.ok) assert.equal(other.code, "NOT_FOUND");

  const history = await getAssetHistory(tech, assetA.assetCode);
  assert.equal(history.ok, false);
  if (!history.ok) assert.equal(history.code, "FORBIDDEN");
});

test("ASSET-05 BM: list/export scoped only, write forbidden", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const bm = makeCtx("BUILDING_MANAGER", [fx.buildingA.id]);
  const assetA = await createOk(admin, `${tag}-BM-A`);
  const assetB = await createOk(admin, `${tag}-BM-B`, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
  });

  const list = await listAssets(bm, { ...defaultFilters, q: tag, pageSize: 100 });
  assert.equal(list.ok, true);
  if (list.ok) {
    assert.ok(list.data.rows.every((row) => row.buildingId === fx.buildingA.id));
    assert.ok(list.data.rows.some((row) => row.assetCode === assetA.assetCode));
    assert.ok(!list.data.rows.some((row) => row.assetCode === assetB.assetCode));
  }

  const exported = await exportRows(bm, { ...defaultFilters, q: tag, pageSize: 100 });
  assert.equal(exported.ok, true);
  if (exported.ok) {
    const codes = exported.data.rows.map((row) => row[0]);
    assert.ok(codes.includes(assetA.assetCode));
    assert.ok(!codes.includes(assetB.assetCode));
  }

  const write = await createAsset(bm, payload(`${tag}-BM-C`));
  assert.equal(write.ok, false);
  if (!write.ok) assert.equal(write.code, "FORBIDDEN");
});

test("ASSET-06 location: floor/room mismatch => 422 with field", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const badFloor = await createAsset(admin, payload(`${tag}-LOC-F`, {
    floorId: fx.floorB1.id,
    roomId: null,
  }));
  assert.equal(badFloor.ok, false);
  if (!badFloor.ok) {
    assert.equal(badFloor.code, "INVALID_LOCATION");
    assert.equal(badFloor.details?.field, "floorId");
  }
  const badRoom = await createAsset(admin, payload(`${tag}-LOC-R`, {
    roomId: fx.roomA2R.id,
  }));
  assert.equal(badRoom.ok, false);
  if (!badRoom.ok) {
    assert.equal(badRoom.code, "INVALID_LOCATION");
    assert.equal(badRoom.details?.field, "roomId");
  }
});

test("ASSET-07 composite FK rejects inconsistent raw SQL insert", { skip }, async () => {
  const code = `${tag}-RAW-MISMATCH`;
  await assert.rejects(() =>
    prisma.$executeRaw`
      INSERT INTO "assets" ("asset_code", "asset_name", "equipment_type_id", "category_id", "division_id", "building_id", "floor_id", "updated_at")
      VALUES (${code}, 'Bad location', ${fx.typeA.id}, ${fx.categoryA.id}, ${fx.divisionA.id}, ${fx.buildingA.id}, ${fx.floorB1.id}, NOW())
    `,
  );
  const row = await prisma.asset.findFirst({ where: { assetCode: code } });
  assert.equal(row, null);
});

test("ASSET-08 inactive masters rejected on create", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const cases: Array<{ suffix: string; overrides: Partial<CreateAssetInput>; field: string }> = [
    {
      suffix: "BLD",
      overrides: {
        buildingId: fx.buildingInactive.id,
        floorId: fx.floorInactiveBldg.id,
        roomId: fx.roomInactiveBldgR.id,
      },
      field: "buildingId",
    },
    {
      suffix: "FLR",
      overrides: { floorId: fx.floorAInactive.id, roomId: fx.roomAInactiveR.id },
      field: "floorId",
    },
    {
      suffix: "ROM",
      overrides: { roomId: fx.roomA1Inactive.id },
      field: "roomId",
    },
    { suffix: "CAT", overrides: { categoryId: fx.categoryInactive.id }, field: "categoryId" },
    { suffix: "TYP", overrides: { equipmentTypeId: fx.typeInactive.id }, field: "equipmentTypeId" },
    { suffix: "DIV", overrides: { divisionId: fx.divisionInactive.id }, field: "divisionId" },
  ];
  for (const item of cases) {
    const result = await createAsset(admin, payload(`${tag}-INACT-${item.suffix}`, item.overrides));
    assert.equal(result.ok, false, `expected inactive ${item.field} rejected`);
    if (!result.ok) {
      assert.equal(result.code, "MASTER_INACTIVE");
      assert.equal(result.details?.field, item.field);
    }
  }
});

test("ASSET-09 edit with unchanged inactive master still succeeds", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const cat = await prisma.assetCategory.create({
    data: { categoryCode: `${tag}-EDITCAT`, categoryName: `Edit Cat ${tag}` },
  });
  const asset = await createOk(admin, `${tag}-INACTIVE-EDIT`, { categoryId: cat.id });
  await prisma.assetCategory.update({ where: { id: cat.id }, data: { isActive: false } });
  const updated = await updateAsset(admin, asset.assetCode, {
    assetName: "Nama Baru",
    updatedAt: asset.updatedAt,
  });
  assert.equal(updated.ok, true);
  if (updated.ok) assert.equal(updated.data.assetName, "Nama Baru");
});

test("ASSET-10 create/update schemas reject status and assetCode mutation", { skip }, async () => {
  const parsedCreate = await import("../../lib/assets/schemas");
  const base = payload(`${tag}-SCHEMA`);
  assert.equal(parsedCreate.createSchema.safeParse({ ...base, status: "RETIRED" }).success, false);
  assert.equal(
    parsedCreate.updateSchema.safeParse({
      assetName: "X",
      updatedAt: new Date().toISOString(),
      assetCode: "BARU",
      status: "ACTIVE",
    }).success,
    false,
  );
});

test("ASSET-11 duplicate code case-insensitive and reserved code rejected", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  await createOk(admin, `${tag}-DUP`);
  const duplicate = await createAsset(admin, payload(`${tag}-dup`));
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, "DUPLICATE_CODE");

  const reserved = await createAsset(admin, payload("new"));
  assert.equal(reserved.ok, false);
  if (!reserved.ok) {
    assert.equal(reserved.code, "INVALID_INPUT");
    assert.equal(reserved.details?.field, "assetCode");
  }
});

test("ASSET-12 retired PATCH 409 READ_ONLY and DELETE always 405", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const chief = makeCtx("CHIEF", []);
  const asset = await createOk(admin, `${tag}-RETIRED-EDIT`);
  const retired = await changeStatus(chief, asset.assetCode, {
    to: "RETIRED",
    reason: "Sudah tidak layak",
  });
  assert.equal(retired.ok, true);
  if (!retired.ok) return;

  const patched = await updateAsset(admin, asset.assetCode, {
    assetName: "Tidak Boleh",
    updatedAt: retired.data.updatedAt,
  });
  assert.equal(patched.ok, false);
  if (!patched.ok) assert.equal(patched.code, "READ_ONLY");

  const route = await import("../../app/api/assets/[code]/route");
  const response = route.DELETE();
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET, PATCH");
});

test("ASSET-13 stale updatedAt and concurrent status change", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  const asset = await createOk(admin, `${tag}-STALE`);
  const stale = await updateAsset(admin, asset.assetCode, {
    assetName: "Stale",
    updatedAt: new Date(0).toISOString(),
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, "STALE");

  const concurrent = await createOk(admin, `${tag}-CONC`);
  const [a, b] = await Promise.all([
    changeStatus(sup, concurrent.assetCode, { to: "OUT_OF_SERVICE", reason: "Uji paralel satu" }),
    changeStatus(sup, concurrent.assetCode, { to: "OUT_OF_SERVICE", reason: "Uji paralel dua" }),
  ]);
  const results = [a, b];
  assert.equal(results.filter((r) => r.ok).length, 1);
  const failed = results.find((r) => !r.ok);
  assert.ok(failed && !failed.ok);
  if (failed && !failed.ok) {
    assert.ok(["STALE", "INVALID_TRANSITION"].includes(failed.code));
  }
  const after = await getAssetByCode(admin, concurrent.assetCode);
  assert.equal(after.ok, true);
  if (after.ok) assert.equal(after.data.status, "OUT_OF_SERVICE");
});

test("ASSET-14 relocate building: supervisor forbidden, chief succeeds", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  const chief = makeCtx("CHIEF", []);
  const asset = await createOk(admin, `${tag}-RELOC`);
  const denied = await updateAsset(sup, asset.assetCode, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
    updatedAt: asset.updatedAt,
  });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.code, "FORBIDDEN");

  const moved = await updateAsset(chief, asset.assetCode, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
    updatedAt: asset.updatedAt,
  });
  assert.equal(moved.ok, true);
  if (moved.ok) assert.equal(moved.data.buildingId, fx.buildingB.id);
});

test("ASSET-15 retire permissions and no reactivation", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const chief = makeCtx("CHIEF", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  const asset = await createOk(admin, `${tag}-STAT`);

  const supRetire = await changeStatus(sup, asset.assetCode, {
    to: "RETIRED",
    reason: "Coba pensiun",
  });
  assert.equal(supRetire.ok, false);
  if (!supRetire.ok) assert.equal(supRetire.code, "FORBIDDEN");

  const adminRetire = await changeStatus(admin, asset.assetCode, {
    to: "RETIRED",
    reason: "Coba pensiun admin",
  });
  assert.equal(adminRetire.ok, false);
  if (!adminRetire.ok) assert.equal(adminRetire.code, "FORBIDDEN");

  const chiefRetire = await changeStatus(chief, asset.assetCode, {
    to: "RETIRED",
    reason: "Pensiun disetujui",
  });
  assert.equal(chiefRetire.ok, true);
  if (!chiefRetire.ok) return;
  assert.equal(chiefRetire.data.status, "RETIRED");
  assert.ok(chiefRetire.data.retiredAt);

  const reactivate = await changeStatus(chief, asset.assetCode, {
    to: "ACTIVE",
    reason: "Coba aktifkan lagi",
  });
  assert.equal(reactivate.ok, false);
  if (!reactivate.ok) {
    assert.ok(["READ_ONLY", "INVALID_TRANSITION"].includes(reactivate.code));
  }
});

test("ASSET-16 retire request workflow", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const chief = makeCtx("CHIEF", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);

  const a = await createOk(admin, `${tag}-RET1`);
  const req = await requestRetire(sup, a.assetCode, { reason: "Usulkan pensiun aset" });
  assert.equal(req.ok, true);
  if (!req.ok) return;
  assert.ok(req.data.retireRequestedAt);

  const second = await requestRetire(sup, a.assetCode, { reason: "Usulkan lagi" });
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.code, "RETIRE_REQUEST_EXISTS");

  const approved = await changeStatus(chief, a.assetCode, {
    to: "RETIRED",
    reason: "Usulan disetujui",
  });
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.data.status, "RETIRED");
    assert.ok(approved.data.retiredAt);
    assert.equal(approved.data.retireRequestedAt, null);
  }

  const onRetired = await requestRetire(sup, a.assetCode, { reason: "Usulkan lagi" });
  assert.equal(onRetired.ok, false);
  if (!onRetired.ok) assert.equal(onRetired.code, "READ_ONLY");

  const b = await createOk(admin, `${tag}-RET2`);
  await requestRetire(sup, b.assetCode, { reason: "Usulkan pensiun B" });
  const rejectNoReason = await resolveRetire(chief, b.assetCode, {});
  assert.equal(rejectNoReason.ok, false);
  if (!rejectNoReason.ok) assert.equal(rejectNoReason.code, "INVALID_INPUT");
  const rejected = await resolveRetire(chief, b.assetCode, { reason: "Masih layak dipakai" });
  assert.equal(rejected.ok, true);
  if (rejected.ok) assert.equal(rejected.data.retireRequestedAt, null);

  const c = await createOk(admin, `${tag}-RET3`);
  await requestRetire(sup, c.assetCode, { reason: "Usulkan pensiun C" });
  const cancelled = await resolveRetire(sup, c.assetCode, {});
  assert.equal(cancelled.ok, true);
  if (cancelled.ok) assert.equal(cancelled.data.retireRequestedAt, null);
});

test("ASSET-17 export limit above 10000 rows => 422", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const prefix = `${tag}LIM`;
  try {
    await prisma.$executeRaw`
      INSERT INTO "assets" ("asset_code", "asset_name", "equipment_type_id", "category_id", "division_id", "building_id", "floor_id", "room_id", "updated_at")
      SELECT ${prefix} || g::text, 'Limit ' || g::text, ${fx.typeA.id}, ${fx.categoryA.id}, ${fx.divisionA.id}, ${fx.buildingA.id}, ${fx.floorA1.id}, ${fx.roomA1R.id}, NOW()
      FROM generate_series(1, 10001) AS g
    `;
    const result = await exportRows(admin, {
      ...defaultFilters,
      buildingId: fx.buildingA.id,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "EXPORT_LIMIT");
  } finally {
    await prisma.asset.deleteMany({ where: { assetCode: { startsWith: prefix } } });
  }
});

test("ASSET-18 export audit written; audit failure rejects before return", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const assetB = await createOk(admin, `${tag}-EXPAUD`, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB1.id,
    roomId: fx.roomB1R.id,
  });
  const result = await exportRows(admin, {
    ...defaultFilters,
    buildingId: fx.buildingB.id,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(result.data.rows.some((row) => row[0] === assetB.assetCode));
  }
  const audit = await prisma.auditLog.findFirst({
    where: { action: "ASSET_EXPORT", actorUserId: admin.userId },
    orderBy: { id: "desc" },
  });
  assert.ok(audit);

  const bogusAdmin = { ...admin, userId: 2_000_000_000 };
  await assert.rejects(() =>
    exportRows(bogusAdmin, {
      ...defaultFilters,
      buildingId: fx.buildingB.id,
    }),
  );
});

test("ASSET-19 safeNext blocks open redirect", { skip }, () => {
  assert.equal(safeNext("//evil.com"), "/");
  assert.equal(safeNext("https://evil.com"), "/");
  assert.equal(safeNext("/\\evil"), "/");
  assert.equal(safeNext("/assets/AC-01"), "/assets/AC-01");
});

test("ASSET-20 every mutation audited, audit failure rolls back, history omits IP/UA", { skip }, async () => {
  const admin = makeCtx("ADMIN", []);
  const sup = makeCtx("SUPERVISOR", [fx.buildingA.id]);
  const asset = await createOk(admin, `${tag}-AUDIT`);

  const createAudit = await prisma.auditLog.findFirst({
    where: {
      action: "ASSET_CREATE",
      entityType: "assets",
      entityId: String(asset.id),
      actorUserId: admin.userId,
    },
  });
  assert.ok(createAudit);

  const updated = await updateAsset(admin, asset.assetCode, {
    assetName: "Audit Update",
    updatedAt: asset.updatedAt,
  });
  assert.equal(updated.ok, true);
  if (!updated.ok) return;
  const updateAudit = await prisma.auditLog.findFirst({
    where: { action: "ASSET_UPDATE", entityType: "assets", entityId: String(asset.id) },
  });
  assert.ok(updateAudit);

  const status = await changeStatus(sup, asset.assetCode, {
    to: "OUT_OF_SERVICE",
    reason: "Audit status",
  });
  assert.equal(status.ok, true);
  const statusAudit = await prisma.auditLog.findFirst({
    where: { action: "ASSET_STATUS", entityType: "assets", entityId: String(asset.id) },
    orderBy: { id: "desc" },
  });
  assert.ok(statusAudit);
  assert.equal(statusAudit.reason, "Audit status");

  const history = await getAssetHistory(admin, asset.assetCode);
  assert.equal(history.ok, true);
  if (history.ok) {
    assert.ok(history.data.rows.length >= 3);
    for (const row of history.data.rows) {
      assert.equal("ipAddress" in row, false);
      assert.equal("userAgent" in row, false);
      assert.equal("ip" in row, false);
      assert.equal("user_agent" in row, false);
    }
  }

  const bogusAdmin = { ...admin, userId: 2_000_000_000 };
  const rollbackCode = `${tag}-ROLLBACK`;
  const failed = await createAsset(bogusAdmin, payload(rollbackCode));
  assert.equal(failed.ok, false);
  const leftover = await prisma.asset.findFirst({ where: { assetCode: rollbackCode } });
  assert.equal(leftover, null);
});
