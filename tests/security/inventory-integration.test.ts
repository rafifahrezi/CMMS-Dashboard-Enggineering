import "dotenv/config";
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../lib/prisma";
import type { AuthContext } from "../../lib/types/auth";
import {
  INV_PERMISSION_MATRIX,
  INV_PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  type RoleCode,
} from "../../lib/authorization/permissions";
import {
  adjustmentCreateSchema,
  opnameCreateSchema,
  partCreateSchema,
  partUpdateSchema,
  purchaseRequestCreateSchema,
  stockInSchema,
} from "../../lib/inventory/schemas";
import {
  decideAdjustment,
  createAdjustment,
  createPart,
  createPurchaseRequest,
  createStockCount,
  decidePurchaseRequest,
  decideStockCount,
  deactivatePart,
  exportInventoryReportCsv,
  getInventoryReport,
  getInventoryStats,
  getMovement,
  getPart,
  getPurchaseRequest,
  listAdjustments,
  listBalances,
  listLowStock,
  listMovements,
  listParts,
  listPurchaseRequests,
  listStockCounts,
  postStockIn,
  updatePart,
} from "../../lib/inventory/service";
import {
  addWoPart,
  removeWoPart,
  updateWoPart,
} from "../../lib/work-orders/service";

const dbUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
const isTestDb = /(?:^|[/:])engineer_pu_test(?:\?|$)/.test(dbUrl);
const skip = !isTestDb;

const tag = `inv${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const codePrefix = tag.toUpperCase();
const originalEnv = { INV_PR_BM_ABOVE: process.env.INV_PR_BM_ABOVE };

type FixtureUser = { id: number; name: string };

let buildingA: { id: number; buildingCode: string; buildingName: string };
let buildingB: { id: number; buildingCode: string; buildingName: string };
let equipmentTypeId: number;
let assetId: number;
let roleIdByCode: Record<string, number> = {};
const userIds: number[] = [];
const users: Record<"admin" | "chief" | "bm" | "sup" | "supB" | "tech" | "tech2" | "techB", FixtureUser> =
  {} as never;
const ctxs: Record<keyof typeof users, AuthContext> = {} as never;
let seq = 0;

function makeCtx(role: RoleCode, user: FixtureUser, buildingIds: number[]): AuthContext {
  return {
    sessionId: 0,
    userId: user.id,
    employeeCode: `INV-${tag}-${user.id}`,
    name: user.name,
    email: `${tag}.${user.id}@example.test`,
    username: `${tag}.${user.id}`,
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    globalBuildingScope: role === "ADMIN" || role === "CHIEF",
    buildingIds,
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

async function createUser(suffix: string, role: RoleCode): Promise<FixtureUser> {
  const user = await prisma.user.create({
    data: {
      employeeCode: `INV-${tag}-${suffix}`.toUpperCase(),
      name: `INV ${suffix} ${tag}`,
      email: `${tag}.${suffix.toLowerCase()}@example.test`,
      username: `${tag}.${suffix.toLowerCase()}`,
      roleId: roleIdByCode[role]!,
      isActive: true,
    },
    select: { id: true, name: true },
  });
  userIds.push(user.id);
  return user;
}

function partCode(suffix: string): string {
  return `${codePrefix}-${++seq}-${suffix.toUpperCase()}`;
}

async function createPartOk(
  suffix: string,
  overrides: Record<string, unknown> = {},
  actor: AuthContext = ctxs.admin,
) {
  const code = partCode(suffix);
  const result = await createPart(actor, {
    code,
    name: `Part ${suffix} ${tag}`,
    unit: "pcs",
    itemType: "SPARE_PART",
    minStock: 5,
    unitCost: "1000",
    equipmentTypeIds: [equipmentTypeId],
    ...overrides,
  } as Parameters<typeof createPart>[1]);
  assert.equal(result.ok, true, JSON.stringify(!result.ok ? result : ""));
  if (!result.ok) throw new Error(`createPart failed ${code}`);
  return result.data;
}

async function stockInOk(
  partId: number,
  buildingId: number,
  qty: number,
  extra: Record<string, unknown> = {},
  actor: AuthContext = ctxs.sup,
) {
  const result = await postStockIn(
    actor,
    { partId, buildingId, qty, ...extra } as Parameters<typeof postStockIn>[1],
  );
  assert.equal(result.ok, true, JSON.stringify(!result.ok ? result : ""));
  if (!result.ok) throw new Error("stockIn failed");
  return result.data;
}

async function balanceQty(partId: number, buildingId: number): Promise<number> {
  const row = await prisma.stockBalance.findUnique({
    where: { partId_buildingId: { partId, buildingId } },
    select: { qty: true },
  });
  return row?.qty ?? 0;
}

before(async () => {
  if (!isTestDb) return;
  process.env.INV_PR_BM_ABOVE = "1000";
  const roles = await prisma.role.findMany({ select: { id: true, code: true } });
  roleIdByCode = Object.fromEntries(roles.map((row) => [row.code, row.id]));
  for (const code of ROLES) assert.ok(roleIdByCode[code], `missing role ${code}`);

  buildingA = await prisma.building.create({
    data: { buildingCode: `${codePrefix}-BA`, buildingName: `Inv Building A ${tag}` },
  });
  buildingB = await prisma.building.create({
    data: { buildingCode: `${codePrefix}-BB`, buildingName: `Inv Building B ${tag}` },
  });
  const floorA = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${codePrefix}-FA`, floorName: `Floor A ${tag}` },
  });
  const category = await prisma.assetCategory.create({
    data: { categoryCode: `${codePrefix}-CAT`, categoryName: `Inv Cat ${tag}` },
  });
  const type = await prisma.equipmentType.create({
    data: {
      equipmentTypeCode: `${codePrefix}-TYP`,
      equipmentTypeName: `Inv Type ${tag}`,
      equipmentFamily: "INV_TEST",
    },
  });
  equipmentTypeId = type.id;
  const division = await prisma.division.create({
    data: { divisionCode: `${codePrefix}-DIV`, divisionName: `Inv Div ${tag}` },
  });

  users.admin = await createUser("admin", "ADMIN");
  users.chief = await createUser("chief", "CHIEF");
  users.bm = await createUser("bm", "BUILDING_MANAGER");
  users.sup = await createUser("sup", "SUPERVISOR");
  users.supB = await createUser("supb", "SUPERVISOR");
  users.tech = await createUser("tech", "TECHNICIAN");
  users.tech2 = await createUser("tech2", "TECHNICIAN");
  users.techB = await createUser("techb", "TECHNICIAN");

  ctxs.admin = makeCtx("ADMIN", users.admin, []);
  ctxs.chief = makeCtx("CHIEF", users.chief, []);
  ctxs.bm = makeCtx("BUILDING_MANAGER", users.bm, [buildingA.id]);
  ctxs.sup = makeCtx("SUPERVISOR", users.sup, [buildingA.id]);
  ctxs.supB = makeCtx("SUPERVISOR", users.supB, [buildingB.id]);
  ctxs.tech = makeCtx("TECHNICIAN", users.tech, [buildingA.id]);
  ctxs.tech2 = makeCtx("TECHNICIAN", users.tech2, [buildingA.id]);
  ctxs.techB = makeCtx("TECHNICIAN", users.techB, [buildingB.id]);

  const asset = await prisma.asset.create({
    data: {
      assetCode: `${codePrefix}-AST`,
      assetName: `Inv Asset ${tag}`,
      equipmentTypeId,
      categoryId: category.id,
      divisionId: division.id,
      buildingId: buildingA.id,
      floorId: floorA.id,
    },
    select: { id: true },
  });
  assetId = asset.id;
});

beforeEach(() => {
  if (!isTestDb) return;
  process.env.INV_PR_BM_ABOVE = "1000";
});

after(async () => {
  if (originalEnv.INV_PR_BM_ABOVE === undefined) delete process.env.INV_PR_BM_ABOVE;
  else process.env.INV_PR_BM_ABOVE = originalEnv.INV_PR_BM_ABOVE;
  if (!isTestDb || !buildingA) return;
  const buildingIds = [buildingA.id, buildingB.id];
  const parts = await prisma.sparePart.findMany({
    where: { code: { startsWith: codePrefix } },
    select: { id: true },
  });
  const partIds = parts.map((row) => row.id);
  const wos = await prisma.workOrder.findMany({
    where: { OR: [{ createdById: { in: userIds } }, { buildingId: { in: buildingIds } }] },
    select: { id: true },
  });
  const woIds = wos.map((row) => row.id);

  await prisma.woPartUsed.deleteMany({
    where: { OR: [{ workOrderId: { in: woIds } }, { partId: { in: partIds } }] },
  });
  await prisma.stockAdjustment.deleteMany({
    where: { OR: [{ partId: { in: partIds } }, { buildingId: { in: buildingIds } }] },
  });
  await prisma.stockMovement.deleteMany({
    where: { OR: [{ partId: { in: partIds } }, { buildingId: { in: buildingIds } }] },
  });
  await prisma.stockCount.deleteMany({ where: { buildingId: { in: buildingIds } } });
  await prisma.purchaseRequest.deleteMany({ where: { buildingId: { in: buildingIds } } });
  await prisma.stockBalance.deleteMany({
    where: { OR: [{ partId: { in: partIds } }, { buildingId: { in: buildingIds } }] },
  });
  if (woIds.length > 0) {
    await prisma.woApproval.deleteMany({ where: { woId: { in: woIds } } });
    await prisma.woStatusLog.deleteMany({ where: { woId: { in: woIds } } });
    await prisma.woTask.deleteMany({ where: { woId: { in: woIds } } });
    await prisma.woAttachment.deleteMany({ where: { woId: { in: woIds } } });
    await prisma.workOrder.deleteMany({ where: { id: { in: woIds } } });
  }
  await prisma.partEquipmentType.deleteMany({ where: { partId: { in: partIds } } });
  await prisma.sparePart.deleteMany({ where: { id: { in: partIds } } });
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { actorUserId: { in: userIds } },
        { entityType: "spare_parts", entityId: { in: partIds.map(String) } },
      ],
    },
  });
  await prisma.securityEvent.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.loginAttempt.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.asset.deleteMany({ where: { assetCode: { startsWith: codePrefix } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.floor.deleteMany({ where: { buildingId: { in: buildingIds } } });
  await prisma.assetCategory.deleteMany({ where: { categoryCode: { startsWith: codePrefix } } });
  if (equipmentTypeId) {
    await prisma.equipmentType.deleteMany({ where: { id: equipmentTypeId } });
  }
  await prisma.division.deleteMany({ where: { divisionCode: { startsWith: codePrefix } } });
  await prisma.building.deleteMany({ where: { id: { in: buildingIds } } });
});

test("INV-01: strict schemas and DB permission grants match inv matrix", { skip }, async () => {
  assert.equal(
    partCreateSchema.safeParse({
      code: "X-1",
      name: "Part",
      unit: "pcs",
      unexpected: true,
    }).success,
    false,
  );
  assert.equal(
    stockInSchema.safeParse({ partId: 1, buildingId: 1, qty: 1, extra: "nope" }).success,
    false,
  );
  assert.equal(
    adjustmentCreateSchema.safeParse({
      partId: 1,
      buildingId: 1,
      adjustmentQty: 0,
      reason: "Alasan cukup panjang",
    }).success,
    false,
  );
  assert.equal(
    opnameCreateSchema.safeParse({
      buildingId: 1,
      items: [
        { partId: 1, countedQty: 1 },
        { partId: 1, countedQty: 2 },
      ],
    }).success,
    false,
  );
  assert.equal(
    purchaseRequestCreateSchema.safeParse({
      buildingId: 1,
      items: [{ partId: 1, qty: 0 }],
    }).success,
    false,
  );
  assert.equal(
    partUpdateSchema.safeParse({ updatedAt: new Date().toISOString() }).success,
    false,
  );

  const permissions = await prisma.permission.findMany({
    where: { code: { startsWith: "inv:" } },
    select: { code: true },
  });
  assert.deepEqual(permissions.map((row) => row.code).sort(), [...INV_PERMISSIONS].sort());
  for (const role of ROLES) {
    const rows = await prisma.rolePermission.findMany({
      where: { roleId: roleIdByCode[role]! },
      include: { permission: { select: { code: true } } },
    });
    const actual = rows
      .map((row) => row.permission.code)
      .filter((code) => code.startsWith("inv:"))
      .sort();
    assert.deepEqual(actual, [...INV_PERMISSION_MATRIX[role]].sort(), `${role} DB inv matrix`);
  }
});

test("INV-02: part master CRUD, duplicate rejection, stale update, deactivate, filter", { skip }, async () => {
  const forbidden = await createPart(
    { ...ctxs.tech },
    {
      code: partCode("NOPE"),
      name: "Should fail",
      unit: "pcs",
      itemType: "SPARE_PART",
    },
  );
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) assert.equal(forbidden.code, "FORBIDDEN");

  const part = await createPartOk("master", { category: "Filter", brand: "Acme" });
  assert.equal(part.code.startsWith(codePrefix), true);
  assert.equal(part.equipmentTypes.length, 1);
  assert.equal(part.totalStock, 0);
  assert.equal(part.stockStatus, "OUT_OF_STOCK");

  const duplicate = await createPart(ctxs.admin, {
    code: part.code,
    name: "Duplicate",
    unit: "pcs",
    itemType: "SPARE_PART",
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, "DUPLICATE_CODE");

  const stale = await updatePart(ctxs.admin, part.id, {
    name: "Stale Name",
    updatedAt: "2000-01-01T00:00:00.000Z",
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, "STALE");

  const updated = await updatePart(ctxs.admin, part.id, {
    name: "Part Updated",
    minStock: 2,
    unitCost: "2500.50",
    equipmentTypeIds: [],
    updatedAt: part.updatedAt,
  });
  assert.equal(updated.ok, true, JSON.stringify(!updated.ok ? updated : ""));
  if (updated.ok) {
    assert.equal(updated.data.name, "Part Updated");
    assert.equal(updated.data.unitCost, "2500.50");
    assert.equal(updated.data.equipmentTypes.length, 0);
  }

  const listed = await listParts(ctxs.admin, {
    q: part.code,
    category: "filter",
    itemType: "SPARE_PART",
    active: true,
    sort: "code",
    order: "asc",
    page: 1,
    pageSize: 20,
  });
  assert.equal(listed.ok, true);
  if (listed.ok) {
    assert.equal(listed.data.total, 1);
    assert.equal(listed.data.rows[0]?.id, part.id);
  }

  const deactivated = await deactivatePart(ctxs.admin, part.id);
  assert.equal(deactivated.ok, true);
  if (deactivated.ok) assert.equal(deactivated.data.isActive, false);

  const inactiveStock = await postStockIn(ctxs.sup, {
    partId: part.id,
    buildingId: buildingA.id,
    qty: 1,
  });
  assert.equal(inactiveStock.ok, false);
  if (!inactiveStock.ok) assert.equal(inactiveStock.code, "PART_INACTIVE");
});

test("INV-03: receiving atomic + idempotency, insufficient stock, scope isolation", { skip }, async () => {
  const part = await createPartOk("receive");

  const key = `${tag}-key-1`;
  const first = await stockInOk(part.id, buildingA.id, 10, {
    idempotencyKey: key,
    referenceNumber: "DO-001",
    supplier: "Supplier A",
  });
  assert.equal(first.balanceQty, 10);

  const replay = await stockInOk(part.id, buildingA.id, 10, { idempotencyKey: key });
  assert.equal(replay.balanceQty, 10);
  assert.equal(replay.movement.id, first.movement.id);

  const conflict = await postStockIn(ctxs.sup, {
    partId: part.id,
    buildingId: buildingA.id,
    qty: 11,
    idempotencyKey: key,
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) assert.equal(conflict.code, "IDEMPOTENCY_CONFLICT");

  const movementCount = await prisma.stockMovement.count({
    where: { partId: part.id, idempotencyKey: key },
  });
  assert.equal(movementCount, 1);
  assert.equal(await balanceQty(part.id, buildingA.id), 10);

  const forbiddenIn = await postStockIn(ctxs.tech, {
    partId: part.id,
    buildingId: buildingA.id,
    qty: 1,
  });
  assert.equal(forbiddenIn.ok, false);
  if (!forbiddenIn.ok) assert.equal(forbiddenIn.code, "FORBIDDEN");

  const outOfScopeIn = await postStockIn(ctxs.supB, {
    partId: part.id,
    buildingId: buildingA.id,
    qty: 1,
  });
  assert.equal(outOfScopeIn.ok, false);
  if (!outOfScopeIn.ok) assert.equal(outOfScopeIn.code, "NOT_FOUND");

  const movement = await getMovement(ctxs.sup, first.movement.id);
  assert.equal(movement.ok, true);
  if (movement.ok) {
    assert.equal(movement.data.type, "IN");
    assert.equal(movement.data.status, "POSTED");
    assert.equal(movement.data.building.id, buildingA.id);
  }
  const hiddenMovement = await getMovement(ctxs.techB, first.movement.id);
  assert.equal(hiddenMovement.ok, false);
  if (!hiddenMovement.ok) assert.equal(hiddenMovement.code, "NOT_FOUND");

  const balancesA = await listBalances(ctxs.sup, {
    sort: "partCode",
    order: "asc",
    page: 1,
    pageSize: 50,
  });
  assert.equal(balancesA.ok, true);
  if (balancesA.ok) assert.ok(balancesA.data.rows.some((row) => row.partId === part.id));

  const balancesB = await listBalances(ctxs.supB, {
    sort: "partCode",
    order: "asc",
    page: 1,
    pageSize: 50,
  });
  assert.equal(balancesB.ok, true);
  if (balancesB.ok) assert.equal(balancesB.data.rows.some((row) => row.partId === part.id), false);

  const partAsB = await getPart(ctxs.techB, part.id);
  assert.equal(partAsB.ok, true);
  if (partAsB.ok) {
    assert.equal(partAsB.data.balances.length, 0);
    assert.equal(partAsB.data.recentMovements.length, 0);
  }

  const low = await createPartOk("low", { minStock: 5 });
  await stockInOk(low.id, buildingA.id, 3);
  const lowList = await listLowStock(ctxs.sup, {
    buildingId: buildingA.id,
    sort: "qty",
    order: "asc",
    page: 1,
    pageSize: 100,
  });
  assert.equal(lowList.ok, true);
  if (lowList.ok) {
    const row = lowList.data.rows.find((item) => item.partId === low.id);
    assert.ok(row);
    assert.equal(row?.status, "LOW_STOCK");
    assert.equal(row?.qty, 3);
  }

  const stats = await getInventoryStats(ctxs.sup);
  assert.equal(stats.ok, true);
  if (stats.ok) {
    assert.ok(stats.data.lowStock >= 1);
    assert.ok(stats.data.inStock >= 1);
  }
});

test("INV-04: adjustment requires reason and Chief approval, blocks self-approval", { skip }, async () => {
  const part = await createPartOk("adjust");
  await stockInOk(part.id, buildingA.id, 10);

  const badReason = await createAdjustment(ctxs.sup, {
    partId: part.id,
    buildingId: buildingA.id,
    adjustmentQty: -2,
    reason: "abc",
  });
  assert.equal(badReason.ok, false);
  if (!badReason.ok) assert.equal(badReason.code, "INVALID_INPUT");

  const tooNegative = await createAdjustment(ctxs.sup, {
    partId: part.id,
    buildingId: buildingA.id,
    adjustmentQty: -11,
    reason: "Stok rusak di gudang",
  });
  assert.equal(tooNegative.ok, false);
  if (!tooNegative.ok) assert.equal(tooNegative.code, "INSUFFICIENT_STOCK");

  const requested = await createAdjustment(ctxs.sup, {
    partId: part.id,
    buildingId: buildingA.id,
    adjustmentQty: -3,
    reason: "Barang rusak saat penyimpanan",
  });
  assert.equal(requested.ok, true, JSON.stringify(!requested.ok ? requested : ""));
  if (!requested.ok) throw new Error("adjustment failed");
  assert.equal(requested.data.status, "PENDING");
  assert.equal(await balanceQty(part.id, buildingA.id), 10, "request must not change stock");

  const supApprove = await decideAdjustment(ctxs.sup, requested.data.id, { decision: "APPROVED" });
  assert.equal(supApprove.ok, false);
  if (!supApprove.ok) assert.equal(supApprove.code, "FORBIDDEN");

  const approved = await decideAdjustment(ctxs.chief, requested.data.id, {
    decision: "APPROVED",
    note: "OK",
  });
  assert.equal(approved.ok, true, JSON.stringify(!approved.ok ? approved : ""));
  if (approved.ok) {
    assert.equal(approved.data.status, "APPROVED");
    assert.equal(approved.data.previousQty, 10);
    assert.equal(approved.data.newQty, 7);
    assert.ok(approved.data.movementId);
  }
  assert.equal(await balanceQty(part.id, buildingA.id), 7);

  const movement = await prisma.stockMovement.findFirstOrThrow({
    where: { partId: part.id, type: "ADJUST" },
  });
  assert.equal(movement.qty, -3);
  assert.equal(movement.refType, "ADJUSTMENT");
  assert.equal(movement.approvedById, users.chief.id);

  const again = await decideAdjustment(ctxs.chief, requested.data.id, { decision: "APPROVED" });
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.code, "APPROVAL_NOT_PENDING");

  const selfRequest = await createAdjustment(ctxs.chief, {
    partId: part.id,
    buildingId: buildingA.id,
    adjustmentQty: 1,
    reason: "Koreksi oleh chief sendiri",
  });
  assert.equal(selfRequest.ok, true);
  if (selfRequest.ok) {
    const selfApprove = await decideAdjustment(ctxs.chief, selfRequest.data.id, {
      decision: "APPROVED",
    });
    assert.equal(selfApprove.ok, false);
    if (!selfApprove.ok) assert.equal(selfApprove.code, "SELF_APPROVAL");
  }

  const pending = await listAdjustments(ctxs.sup, { page: 1, pageSize: 50 });
  assert.equal(pending.ok, true);
  if (pending.ok) assert.ok(pending.data.rows.length >= 1);
});

test("INV-05: stock opname snapshot, stale detection, approval applies variance", { skip }, async () => {
  const part = await createPartOk("opname");
  await stockInOk(part.id, buildingA.id, 20);

  const opname = await createStockCount(ctxs.sup, {
    buildingId: buildingA.id,
    notes: "Opname bulanan",
    items: [{ partId: part.id, countedQty: 16 }],
  });
  assert.equal(opname.ok, true, JSON.stringify(!opname.ok ? opname : ""));
  if (!opname.ok) throw new Error("opname failed");
  const item = opname.data.items.find((row) => row.partId === part.id);
  assert.ok(item);
  assert.equal(item?.systemQty, 20);
  assert.equal(item?.countedQty, 16);
  assert.equal(item?.varianceQty, -4);

  // Another movement after snapshot invalidates approval.
  await stockInOk(part.id, buildingA.id, 2);
  const stale = await decideStockCount(ctxs.chief, opname.data.id, { decision: "APPROVED" });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, "STALE");
  assert.equal(await balanceQty(part.id, buildingA.id), 22);

  const fresh = await createStockCount(ctxs.sup, {
    buildingId: buildingA.id,
    items: [{ partId: part.id, countedQty: 19 }],
  });
  assert.equal(fresh.ok, true);
  if (!fresh.ok) throw new Error("second opname failed");
  const freshItem = fresh.data.items.find((row) => row.partId === part.id);
  assert.equal(freshItem?.systemQty, 22);

  const supApprove = await decideStockCount(ctxs.sup, fresh.data.id, { decision: "APPROVED" });
  assert.equal(supApprove.ok, false);
  if (!supApprove.ok) assert.equal(supApprove.code, "FORBIDDEN");

  const approved = await decideStockCount(ctxs.chief, fresh.data.id, { decision: "APPROVED" });
  assert.equal(approved.ok, true, JSON.stringify(!approved.ok ? approved : ""));
  if (approved.ok) {
    assert.equal(approved.data.status, "APPROVED");
    const approvedItem = approved.data.items.find((row) => row.partId === part.id);
    assert.equal(approvedItem?.systemQty, 22, "snapshot must stay preserved");
    assert.equal(approvedItem?.varianceQty, -3);
  }
  assert.equal(await balanceQty(part.id, buildingA.id), 19);
  const adjust = await prisma.stockMovement.findFirstOrThrow({
    where: { partId: part.id, type: "ADJUST", refType: "OPNAME", refId: String(fresh.data.id) },
  });
  assert.equal(adjust.qty, -3);
  assert.equal(adjust.approvedById, users.chief.id);

  const selfOpname = await createStockCount(ctxs.chief, {
    buildingId: buildingA.id,
    items: [{ partId: part.id, countedQty: 19 }],
  });
  assert.equal(selfOpname.ok, true);
  if (selfOpname.ok) {
    const blocked = await decideStockCount(ctxs.chief, selfOpname.data.id, {
      decision: "APPROVED",
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.code, "SELF_APPROVAL");
  }

  const list = await listStockCounts(ctxs.sup, { page: 1, pageSize: 50 });
  assert.equal(list.ok, true);
  if (list.ok) assert.ok(list.data.rows.some((row) => row.id === fresh.data.id));
});

test("INV-06: purchase request threshold, approvals, self-approval, pr-read scope", { skip }, async () => {
  const part = await createPartOk("pr", { unitCost: "100" });

  const lowPr = await createPurchaseRequest(ctxs.sup, {
    buildingId: buildingA.id,
    items: [{ partId: part.id, qty: 2, unitCost: "100" }],
  });
  assert.equal(lowPr.ok, true);
  if (!lowPr.ok) throw new Error("low pr failed");
  assert.equal(lowPr.data.requiredRole, "CHIEF");
  assert.equal(lowPr.data.totalEstimatedCost, "200.00");

  const bmLow = await decidePurchaseRequest(ctxs.bm, lowPr.data.id, { decision: "APPROVED" });
  assert.equal(bmLow.ok, false);
  if (!bmLow.ok) assert.equal(bmLow.code, "WRONG_APPROVER_ROLE");

  const highPr = await createPurchaseRequest(ctxs.sup, {
    buildingId: buildingA.id,
    items: [{ partId: part.id, qty: 2, unitCost: "2000" }],
  });
  assert.equal(highPr.ok, true);
  if (!highPr.ok) throw new Error("high pr failed");
  assert.equal(highPr.data.requiredRole, "BUILDING_MANAGER");
  assert.equal(highPr.data.totalEstimatedCost, "4000.00");

  const supApprove = await decidePurchaseRequest(ctxs.sup, highPr.data.id, {
    decision: "APPROVED",
  });
  assert.equal(supApprove.ok, false);
  if (!supApprove.ok) assert.equal(supApprove.code, "FORBIDDEN");

  const bmApprove = await decidePurchaseRequest(ctxs.bm, highPr.data.id, {
    decision: "APPROVED",
    note: "Sesuai kebutuhan",
  });
  assert.equal(bmApprove.ok, true, JSON.stringify(!bmApprove.ok ? bmApprove : ""));
  if (bmApprove.ok) {
    assert.equal(bmApprove.data.status, "APPROVED");
    assert.equal(bmApprove.data.approvedById, users.bm.id);
  }

  const chiefLow = await decidePurchaseRequest(ctxs.chief, lowPr.data.id, { decision: "APPROVED" });
  assert.equal(chiefLow.ok, true);

  const selfPr = await createPurchaseRequest(ctxs.chief, {
    buildingId: buildingA.id,
    items: [{ partId: part.id, qty: 1, unitCost: "100" }],
  });
  assert.equal(selfPr.ok, true);
  if (selfPr.ok) {
    const selfApprove = await decidePurchaseRequest(ctxs.chief, selfPr.data.id, {
      decision: "APPROVED",
    });
    assert.equal(selfApprove.ok, false);
    if (!selfApprove.ok) assert.equal(selfApprove.code, "SELF_APPROVAL");
  }

  // TECHNICIAN lacks inv:pr-read even though it has inv:read.
  const techListPr = await listPurchaseRequests(ctxs.tech, { page: 1, pageSize: 10 });
  assert.equal(techListPr.ok, false);
  if (!techListPr.ok) assert.equal(techListPr.code, "FORBIDDEN");
  const techGetPr = await getPurchaseRequest(ctxs.tech, highPr.data.id);
  assert.equal(techGetPr.ok, false);
  if (!techGetPr.ok) assert.equal(techGetPr.code, "FORBIDDEN");

  const techPart = await getPart(ctxs.tech, part.id);
  assert.equal(techPart.ok, true);
  if (techPart.ok) assert.equal(techPart.data.purchaseRequests.length, 0);

  const supBList = await listPurchaseRequests(ctxs.supB, { page: 1, pageSize: 50 });
  assert.equal(supBList.ok, true);
  if (supBList.ok) assert.equal(supBList.data.rows.some((row) => row.id === highPr.data.id), false);
  const supBGet = await getPurchaseRequest(ctxs.supB, highPr.data.id);
  assert.equal(supBGet.ok, false);
  if (!supBGet.ok) assert.equal(supBGet.code, "NOT_FOUND");
});

test("INV-07: WO parts consume/update/remove stock atomically with rollback and lock", { skip }, async () => {
  const part = await createPartOk("wopart");
  await stockInOk(part.id, buildingA.id, 10);
  const wo = await prisma.workOrder.create({
    data: {
      type: "CM",
      title: `WO Parts ${tag}`,
      assetId,
      buildingId: buildingA.id,
      assigneeId: users.tech.id,
      createdById: users.sup.id,
      status: "IN_PROGRESS",
      priority: "MEDIUM",
    },
    select: { id: true },
  });

  const nonAssignee = await addWoPart(ctxs.tech2, wo.id, { partId: part.id, qty: 1 });
  assert.equal(nonAssignee.ok, false);
  if (!nonAssignee.ok) assert.equal(nonAssignee.code, "NOT_FOUND");
  const strippedTech = {
    ...ctxs.tech,
    permissions: ctxs.tech.permissions.filter((code) => code !== "wo:execute"),
  };
  const noExecute = await addWoPart(strippedTech, wo.id, { partId: part.id, qty: 1 });
  assert.equal(noExecute.ok, false);
  if (!noExecute.ok) assert.equal(noExecute.code, "FORBIDDEN");

  const added = await addWoPart(ctxs.tech, wo.id, { partId: part.id, qty: 3 });
  assert.equal(added.ok, true, JSON.stringify(!added.ok ? added : ""));
  if (added.ok) {
    assert.equal(added.data.partsUsed.length, 1);
    assert.equal(added.data.partsUsed[0]?.qty, 3);
  }
  assert.equal(await balanceQty(part.id, buildingA.id), 7);

  const outMovement = await prisma.stockMovement.findFirstOrThrow({
    where: { partId: part.id, type: "OUT", refType: "WORK_ORDER", refId: String(wo.id) },
  });
  assert.equal(outMovement.qty, -3);
  assert.equal(outMovement.referenceNumber, `WO-${String(wo.id).padStart(6, "0")}`);

  const duplicate = await addWoPart(ctxs.tech, wo.id, { partId: part.id, qty: 1 });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, "INVALID_STATE");
  assert.equal(await balanceQty(part.id, buildingA.id), 7);

  const over = await addWoPart(ctxs.tech, wo.id, { partId: part.id, qty: 1 });
  assert.equal(over.ok, false);
  const freshPart = await createPartOk("woover");
  await stockInOk(freshPart.id, buildingA.id, 1);
  const insufficient = await addWoPart(ctxs.tech, wo.id, { partId: freshPart.id, qty: 5 });
  assert.equal(insufficient.ok, false);
  if (!insufficient.ok) assert.equal(insufficient.code, "INSUFFICIENT_STOCK");
  assert.equal(await balanceQty(freshPart.id, buildingA.id), 1);
  assert.equal(
    await prisma.woPartUsed.count({ where: { workOrderId: wo.id, partId: freshPart.id } }),
    0,
  );
  assert.equal(
    await prisma.stockMovement.count({
      where: { partId: freshPart.id, refType: "WORK_ORDER", refId: String(wo.id) },
    }),
    0,
  );

  const increased = await updateWoPart(ctxs.tech, wo.id, part.id, { qty: 5 });
  assert.equal(increased.ok, true, JSON.stringify(!increased.ok ? increased : ""));
  assert.equal(await balanceQty(part.id, buildingA.id), 5);

  const decreased = await updateWoPart(ctxs.tech, wo.id, part.id, { qty: 2 });
  assert.equal(decreased.ok, true, JSON.stringify(!decreased.ok ? decreased : ""));
  assert.equal(await balanceQty(part.id, buildingA.id), 8);
  assert.equal(
    await prisma.stockMovement.count({
      where: { partId: part.id, refType: "WO_RETURN", refId: String(wo.id) },
    }),
    1,
  );

  const removed = await removeWoPart(ctxs.tech, wo.id, part.id);
  assert.equal(removed.ok, true, JSON.stringify(!removed.ok ? removed : ""));
  assert.equal(await balanceQty(part.id, buildingA.id), 10);
  if (removed.ok) assert.equal(removed.data.partsUsed.length, 0);

  const lockedAdd = await addWoPart(ctxs.tech, wo.id, { partId: part.id, qty: 4 });
  assert.equal(lockedAdd.ok, true);
  assert.equal(await balanceQty(part.id, buildingA.id), 6);
  await prisma.workOrder.update({ where: { id: wo.id }, data: { status: "CANCELLED", cancelReason: "Test terminal lock" } });
  const lockedUpdate = await updateWoPart(ctxs.tech, wo.id, part.id, { qty: 1 });
  assert.equal(lockedUpdate.ok, false);
  if (!lockedUpdate.ok) assert.equal(lockedUpdate.code, "LOCKED");
  const lockedRemove = await removeWoPart(ctxs.tech, wo.id, part.id);
  assert.equal(lockedRemove.ok, false);
  if (!lockedRemove.ok) assert.equal(lockedRemove.code, "LOCKED");
  assert.equal(await balanceQty(part.id, buildingA.id), 6);
});

test("INV-08: reports and CSV export use real scoped data and permission", { skip }, async () => {
  const part = await createPartOk("report", { category: "ReportCat" });
  await stockInOk(part.id, buildingA.id, 6, { occurredAt: new Date().toISOString() });

  const report = await getInventoryReport(ctxs.sup, {
    buildingId: buildingA.id,
    category: "ReportCat",
  });
  assert.equal(report.ok, true, JSON.stringify(!report.ok ? report : ""));
  if (!report.ok) throw new Error("report failed");
  assert.equal(report.data.stockRows.some((row) => row.partId === part.id), true);
  assert.ok(report.data.summary.movementsIn.count >= 1);
  assert.ok(report.data.summary.movementsIn.qty >= 6);
  assert.ok(report.data.warehouseRows.some((row) => row.buildingId === buildingA.id));
  assert.ok(report.data.movements.some((row) => row.partId === part.id));

  const forbiddenExport = await exportInventoryReportCsv(ctxs.tech, { category: "ReportCat" });
  assert.equal(forbiddenExport.ok, false);
  if (!forbiddenExport.ok) assert.equal(forbiddenExport.code, "FORBIDDEN");

  const exportResult = await exportInventoryReportCsv(ctxs.sup, { category: "ReportCat" });
  assert.equal(exportResult.ok, true, JSON.stringify(!exportResult.ok ? exportResult : ""));
  if (exportResult.ok) {
    assert.ok(exportResult.data.csv.includes(part.code));
    assert.ok(exportResult.data.filename.endsWith(".csv"));
  }

  const outOfScope = await getInventoryReport(ctxs.supB, { buildingId: buildingA.id });
  assert.equal(outOfScope.ok, false);
  if (!outOfScope.ok) assert.equal(outOfScope.code, "NOT_FOUND");

  const movements = await listMovements(ctxs.supB, {
    sort: "occurredAt",
    order: "desc",
    page: 1,
    pageSize: 100,
  });
  assert.equal(movements.ok, true);
  if (movements.ok) assert.equal(movements.data.rows.some((row) => row.partId === part.id), false);
});
