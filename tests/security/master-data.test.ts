import "dotenv/config";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../lib/prisma";
import type { AuthContext } from "../../lib/types/auth";
import type { MasterEntitySlug } from "../../lib/master/registry";
import {
  createMasterData,
  getMasterData,
  listMasterData,
  lookupMasterData,
  setMasterDataStatus,
  updateMasterData,
} from "../../lib/master/service";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const tag = `mdt${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
const assetIds: number[] = [];
const createdIds: Record<MasterEntitySlug, number[]> = {
  buildings: [],
  floors: [],
  rooms: [],
  "asset-categories": [],
  "equipment-types": [],
  divisions: [],
};

function adminCtx(userId: number): AuthContext {
  return {
    sessionId: 0,
    userId,
    employeeCode: "ADMIN-FIXTURE",
    name: "Admin Fixture",
    email: "admin-fixture@example.test",
    username: "admin-fixture",
    role: "ADMIN",
    permissions: [
      "master_data.view",
      "master_data.create",
      "master_data.update",
      "master_data.deactivate",
    ],
    globalBuildingScope: true,
    buildingIds: [],
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

function supervisorCtx(userId: number, buildingIds: number[]): AuthContext {
  return {
    sessionId: 0,
    userId,
    employeeCode: "SUPERVISOR-FIXTURE",
    name: "Supervisor Fixture",
    email: "supervisor-fixture@example.test",
    username: "supervisor-fixture",
    role: "SUPERVISOR",
    permissions: ["master_data.view"],
    globalBuildingScope: false,
    buildingIds,
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

function technicianCtx(userId: number, buildingIds: number[]): AuthContext {
  return {
    sessionId: 0,
    userId,
    employeeCode: "TECH-FIXTURE",
    name: "Technician Fixture",
    email: "tech-fixture@example.test",
    username: "tech-fixture",
    role: "TECHNICIAN",
    permissions: [],
    globalBuildingScope: false,
    buildingIds,
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

async function createUnique(
  slug: MasterEntitySlug,
  ctx: AuthContext,
  payload: Record<string, unknown>,
) {
  const result = await createMasterData(ctx, slug, payload);
  if (!result.ok) return result;
  createdIds[slug].push(result.data.id);
  return result;
}

let adminUserId = 0;
let seededBuildingIds: number[] = [];

before(async () => {
  const admin = await prisma.user.findFirst({
    where: { role: { code: "ADMIN" }, isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!admin) throw new Error("seed an admin first");
  adminUserId = admin.id;

  const buildings = await prisma.building.findMany({
    orderBy: { id: "asc" },
    take: 2,
    select: { id: true, buildingCode: true },
  });
  if (buildings.length < 2) throw new Error("need at least 2 seeded buildings");
  seededBuildingIds = buildings.map((b) => b.id);
});

after(async () => {
  if (assetIds.length > 0) {
    await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  }
  // Use raw SQL ordering to avoid FK violations: assets first, then rooms,
  // floors, buildings, then catalogs.
  for (const id of createdIds.rooms) {
    try {
      await prisma.room.delete({ where: { id } });
    } catch {
      /* ignore */
    }
  }
  for (const id of createdIds.floors) {
    try {
      await prisma.floor.delete({ where: { id } });
    } catch {
      /* ignore */
    }
  }
  for (const id of createdIds.buildings) {
    try {
      await prisma.building.delete({ where: { id } });
    } catch {
      /* ignore */
    }
  }
  for (const id of createdIds["asset-categories"]) {
    try {
      await prisma.assetCategory.delete({ where: { id } });
    } catch {
      /* ignore */
    }
  }
  for (const id of createdIds["equipment-types"]) {
    try {
      await prisma.equipmentType.delete({ where: { id } });
    } catch {
      /* ignore */
    }
  }
  for (const id of createdIds.divisions) {
    try {
      await prisma.division.delete({ where: { id } });
    } catch {
      /* ignore */
    }
  }
  const entityIds = Object.values(createdIds).flat().map(String);
  if (entityIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: {
        module: "master_data",
        entityId: { in: entityIds },
      },
    });
  }
  await prisma.$disconnect();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test("MASTER-01: create building/floor/room with hierarchy validation", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique(
    "buildings",
    ctx,
    { code: `${tag}-BLDG`, name: `Gedung ${tag}`, description: "test" },
  );
  assert.ok(building.ok);
  if (!building.ok) return;
  assert.equal(building.data.code, `${tag}-BLDG`.toUpperCase());
  assert.equal(building.data.isActive, true);

  // Duplicate code
  const dup = await createMasterData(ctx, "buildings", {
    code: `${tag}-bldg`,
    name: "Dupe",
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, "DUPLICATE");

  const floor = await createUnique(
    "floors",
    ctx,
    { buildingId: building.data.id, code: `${tag}-FL01`, name: "Lantai 1", floorOrder: 1 },
  );
  assert.ok(floor.ok);
  if (!floor.ok) return;

  // Floor code unique per building
  const dupFloor = await createMasterData(ctx, "floors", {
    buildingId: building.data.id,
    code: `${tag}-fl01`,
    name: "Lainnya",
  });
  assert.equal(dupFloor.ok, false);
  if (!dupFloor.ok) assert.equal(dupFloor.code, "DUPLICATE");

  // Room with same building
  const room = await createUnique(
    "rooms",
    ctx,
    { floorId: floor.data.id, code: `${tag}-R101`, name: `Ruang ${tag}` },
  );
  assert.ok(room.ok);
  if (!room.ok) return;

  // Duplicate room name per floor
  const dupRoom = await createMasterData(ctx, "rooms", {
    floorId: floor.data.id,
    name: `Ruang ${tag}`,
  });
  assert.equal(dupRoom.ok, false);
  if (!dupRoom.ok) assert.equal(dupRoom.code, "DUPLICATE");
});

test("MASTER-02: parent inactive prevents activation / creation", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique("buildings", ctx, {
    code: `${tag}-PI-BLDG`,
    name: `Gedung PI ${tag}`,
  });
  assert.ok(building.ok);
  if (!building.ok) return;

  const floor = await createUnique("floors", ctx, {
    buildingId: building.data.id,
    code: `${tag}-PI-FL`,
    name: "Lantai PI",
  });
  assert.ok(floor.ok);
  if (!floor.ok) return;

  await setMasterDataStatus(ctx, "buildings", building.data.id, { isActive: false });

  const roomCreate = await createMasterData(ctx, "rooms", {
    floorId: floor.data.id,
    name: "Should Fail",
  });
  assert.equal(roomCreate.ok, false);
  if (!roomCreate.ok) assert.equal(roomCreate.code, "PARENT_INACTIVE");

  await setMasterDataStatus(ctx, "buildings", building.data.id, { isActive: true });
});

test("MASTER-03: status change blocked by active assets for locations", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique("buildings", ctx, {
    code: `${tag}-ASSET-BLDG`,
    name: `Gedung Asset ${tag}`,
  });
  assert.ok(building.ok);
  if (!building.ok) return;
  const floor = await createUnique("floors", ctx, {
    buildingId: building.data.id,
    code: `${tag}-ASSET-FL`,
    name: "Lantai Asset",
  });
  assert.ok(floor.ok);
  if (!floor.ok) return;

  const category = await prisma.assetCategory.findFirst({
    where: { isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  const type = await prisma.equipmentType.findFirst({
    where: { isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  const division = await prisma.division.findFirst({
    where: { isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!category || !type || !division) {
    assert.fail("seed data missing for asset creation");
    return;
  }

  const asset = await prisma.asset.create({
    data: {
      assetCode: `${tag}-ASSET`,
      assetName: "Test Asset",
      categoryId: category.id,
      equipmentTypeId: type.id,
      divisionId: division.id,
      buildingId: building.data.id,
      floorId: floor.data.id,
      status: "ACTIVE",
    },
  });
  assetIds.push(asset.id);

  const deactivate = await setMasterDataStatus(ctx, "buildings", building.data.id, {
    isActive: false,
  });
  assert.equal(deactivate.ok, false);
  if (!deactivate.ok) assert.equal(deactivate.code, "IN_USE");

  await prisma.asset.delete({ where: { id: asset.id } });
  const afterDelete = await setMasterDataStatus(ctx, "buildings", building.data.id, {
    isActive: false,
  });
  assert.equal(afterDelete.ok, true);
  await setMasterDataStatus(ctx, "buildings", building.data.id, { isActive: true });
});

test("MASTER-04: category deactivation requires confirm when in use", async () => {
  const ctx = adminCtx(adminUserId);
  const category = await createUnique("asset-categories", ctx, {
    code: `${tag}-CAT`,
    name: `Kategori ${tag}`,
  });
  assert.ok(category.ok);
  if (!category.ok) return;

  const buildingId = seededBuildingIds[0]!;
  const floor = await prisma.floor.findFirst({
    where: { buildingId },
    select: { id: true },
  });
  const type = await prisma.equipmentType.findFirst({
    where: { isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  const division = await prisma.division.findFirst({
    where: { isActive: true },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!floor || !type || !division) {
    assert.fail("seed data missing");
    return;
  }

  const asset = await prisma.asset.create({
    data: {
      assetCode: `${tag}-CAT-ASSET`,
      assetName: "Asset for category",
      categoryId: category.data.id,
      equipmentTypeId: type.id,
      divisionId: division.id,
      buildingId,
      floorId: floor.id,
      status: "ACTIVE",
    },
  });
  assetIds.push(asset.id);

  const noConfirm = await setMasterDataStatus(ctx, "asset-categories", category.data.id, {
    isActive: false,
  });
  assert.equal(noConfirm.ok, false);
  if (!noConfirm.ok) assert.equal(noConfirm.code, "CONFIRM_REQUIRED");

  const confirmed = await setMasterDataStatus(ctx, "asset-categories", category.data.id, {
    isActive: false,
    confirm: true,
  });
  assert.equal(confirmed.ok, true);

  await prisma.asset.delete({ where: { id: asset.id } });
});

test("MASTER-05: code immutable when referenced; name always mutable", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique("buildings", ctx, {
    code: `${tag}-IMM-BLDG`,
    name: `Gedung Imm ${tag}`,
  });
  assert.ok(building.ok);
  if (!building.ok) return;

  const floor = await createUnique("floors", ctx, {
    buildingId: building.data.id,
    code: `${tag}-IMM-FL`,
    name: "Lantai Imm",
  });
  assert.ok(floor.ok);
  if (!floor.ok) return;

  // Usage from floor child blocks code change
  const codeUpdate = await updateMasterData(ctx, "buildings", building.data.id, {
    code: `${tag}-NEW-CODE`,
    updatedAt: building.data.updatedAt,
  });
  assert.equal(codeUpdate.ok, false);
  if (!codeUpdate.ok) assert.equal(codeUpdate.code, "IN_USE");

  const nameUpdate = await updateMasterData(ctx, "buildings", building.data.id, {
    name: "Nama Diubah",
    updatedAt: building.data.updatedAt,
  });
  assert.equal(nameUpdate.ok, true);
  if (nameUpdate.ok) assert.equal(nameUpdate.data.name, "Nama Diubah");
});

test("MASTER-06: stale write rejected with 409", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique("buildings", ctx, {
    code: `${tag}-STALE-BLDG`,
    name: `Gedung Stale ${tag}`,
  });
  assert.ok(building.ok);
  if (!building.ok) return;

  const staleUpdate = await updateMasterData(ctx, "buildings", building.data.id, {
    name: "Should Fail",
    updatedAt: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.equal(staleUpdate.ok, false);
  if (!staleUpdate.ok) assert.equal(staleUpdate.code, "STALE");
});

test("MASTER-07: scope: supervisor only sees assigned buildings", async () => {
  const ctx = adminCtx(adminUserId);
  const buildingA = await createUnique("buildings", ctx, {
    code: `${tag}-SCOPE-A`,
    name: `Scope A ${tag}`,
  });
  const buildingB = await createUnique("buildings", ctx, {
    code: `${tag}-SCOPE-B`,
    name: `Scope B ${tag}`,
  });
  assert.ok(buildingA.ok && buildingB.ok);
  if (!buildingA.ok || !buildingB.ok) return;

  const sup = supervisorCtx(adminUserId + 9001, [buildingA.data.id]);
  const detailA = await getMasterData(sup, "buildings", buildingA.data.id);
  assert.equal(detailA.ok, true);
  const detailB = await getMasterData(sup, "buildings", buildingB.data.id);
  assert.equal(detailB.ok, false);
  if (!detailB.ok) assert.equal(detailB.code, "NOT_FOUND");

  const floorB = await createUnique("floors", ctx, {
    buildingId: buildingB.data.id,
    code: `${tag}-SCOPE-B-FL`,
    name: "Lantai B",
  });
  assert.ok(floorB.ok);
  if (!floorB.ok) return;

  const floors = await listMasterData(sup, "floors", {
    status: "all",
    page: 1,
    pageSize: 100,
  });
  assert.equal(floors.ok, true);
  if (floors.ok) {
    assert.ok(!floors.data.rows.some((row) => row.buildingId === buildingB.data.id));
  }
  const detailFloorB = await getMasterData(sup, "floors", floorB.data.id);
  assert.equal(detailFloorB.ok, false);
  if (!detailFloorB.ok) assert.equal(detailFloorB.code, "NOT_FOUND");
});

test("MASTER-08: lookup filters by scope and effective status", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique("buildings", ctx, {
    code: `${tag}-LK-BLDG`,
    name: `Lookup ${tag}`,
  });
  assert.ok(building.ok);
  if (!building.ok) return;

  const tech = technicianCtx(adminUserId + 9002, [building.data.id]);
  const buildings = await lookupMasterData(tech, "buildings");
  assert.ok(buildings.ok);
  if (buildings.ok) {
    assert.ok(buildings.data.some((row) => row.id === building.data.id));
  }

  await setMasterDataStatus(ctx, "buildings", building.data.id, { isActive: false });
  const afterInactive = await lookupMasterData(tech, "buildings");
  assert.ok(afterInactive.ok);
  if (afterInactive.ok) {
    assert.ok(!afterInactive.data.some((row) => row.id === building.data.id));
  }

  const include = await lookupMasterData(tech, "buildings", {
    includeId: building.data.id,
  });
  assert.ok(include.ok);
  if (include.ok) {
    assert.equal(include.data[0]?.id, building.data.id);
  }
  await setMasterDataStatus(ctx, "buildings", building.data.id, { isActive: true });
});

test("MASTER-09: mutations audited", async () => {
  const ctx = adminCtx(adminUserId);
  const building = await createUnique("buildings", ctx, {
    code: `${tag}-AUDIT-BLDG`,
    name: `Audit ${tag}`,
  });
  assert.ok(building.ok);
  if (!building.ok) return;

  const audit = await prisma.auditLog.findFirst({
    where: {
      action: "MASTER_CREATE",
      module: "master_data",
      entityType: "buildings",
      entityId: String(building.data.id),
    },
    orderBy: { id: "desc" },
  });
  assert.ok(audit);
  assert.equal(audit?.actorUserId, adminUserId);
});

test("MASTER-10: invalid entity / missing permission rejected", async () => {
  const noCtx: AuthContext = {
    ...adminCtx(adminUserId),
    permissions: [],
  };
  const result = await listMasterData(noCtx, "buildings", {
    status: "active",
    page: 1,
    pageSize: 20,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "FORBIDDEN");
});

test("MASTER-11: audit failure rolls back the mutation", async () => {
  // Nonexistent actorUserId violates the audit_logs -> users foreign key inside
  // the same transaction, so the master row must roll back too.
  const ctx = adminCtx(2_000_000_000);
  const code = `${tag}-ROLLBACK`;
  await assert.rejects(
    createMasterData(ctx, "buildings", { code, name: "Rollback" }),
  );
  const leftover = await prisma.building.findFirst({
    where: { buildingCode: code },
    select: { id: true },
  });
  assert.equal(leftover, null);
});
