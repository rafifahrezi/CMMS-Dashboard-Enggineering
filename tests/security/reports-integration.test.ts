import "dotenv/config";
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../../lib/prisma";
import { Prisma } from "../../generated/prisma/client";
import { hashPassword } from "../../lib/auth/password";
import { login } from "../../lib/auth/login";
import { resolveAuthContextFromToken } from "../../lib/auth/session";
import { startMfaSetupForPendingSession, verifyMfaCode } from "../../lib/auth/account";
import { currentTotpStep, hotp } from "../../lib/auth/mfa";
import { clearRateLimitStore } from "../../lib/security/rate-limit";
import { hasPermission } from "../../lib/authorization/access-control";
import {
  REPORT_PERMISSION_MATRIX,
  REPORT_PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  type RoleCode,
} from "../../lib/authorization/permissions";
import type { AuthContext } from "../../lib/types/auth";
import { runReport, listReportCatalog } from "../../lib/reports/registry";
import { ReportError, runInReportTransaction } from "../../lib/reports/runner";
import { exportReportCsv } from "../../lib/reports/export";
import type { ReportFilters } from "../../lib/reports/types";

const dbUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
const isTestDb = /(?:^|[/:])engineer_pu_test(?:\?|$)/.test(dbUrl);
const skip = !isTestDb;

const PASSWORD = "KudaTerbang!2026";
const tag = `rp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

type UserKey = "admin" | "chief" | "bm" | "sup" | "tech" | "tech2" | "techB";
type FixtureUser = { id: number; email: string; username: string };

let buildingA: { id: number };
let buildingB: { id: number };
let floorA: { id: number };
let floorB: { id: number };
let roomA: { id: number };
let roomB: { id: number };
let category: { id: number };
let type: { id: number };
let division: { id: number };
let roleIdByCode: Record<string, number> = {};
let passwordHash = "";
let sessionCounter = 0;
const userIds: number[] = [];
const users: Record<UserKey, FixtureUser> = {} as never;
const ctxs: Record<UserKey, AuthContext> = {} as never;

function wib(y: number, m: number, d: number, h = 0, min = 0): Date {
  return new Date(Date.UTC(y, m - 1, d, h - 7, min));
}

const filters: ReportFilters = {
  from: "2026-01-01",
  to: "2026-01-31",
  buildingId: "ALL",
  bucket: "month",
};

async function createUser(suffix: string, role: RoleCode, buildingIds: number[]): Promise<FixtureUser> {
  const user = await prisma.user.create({
    data: {
      employeeCode: `RP-${tag}-${suffix}`.toUpperCase(),
      name: `RP ${suffix} ${tag}`,
      email: `${tag}.${suffix.toLowerCase()}@example.test`,
      username: `${tag}.${suffix.toLowerCase()}`,
      roleId: roleIdByCode[role]!,
      isActive: true,
      credential: { create: { passwordHash } },
      ...(buildingIds.length
        ? { buildings: { create: buildingIds.map((buildingId) => ({ buildingId })) } }
        : {}),
    },
    select: { id: true, email: true, username: true },
  });
  userIds.push(user.id);
  return user;
}

async function loginCtx(user: FixtureUser): Promise<AuthContext> {
  clearRateLimitStore();
  sessionCounter += 1;
  const result = await login({
    identifier: user.email,
    password: PASSWORD,
    ipAddress: `198.51.100.${sessionCounter}`,
  });
  if (result.status === "ok") {
    const ctx = await resolveAuthContextFromToken(result.token);
    assert.ok(ctx, "login context");
    return ctx;
  }
  assert.equal(result.status, "mfa_required", "privileged login requires MFA");
  if (result.status !== "mfa_required") throw new Error("login failed");
  const setup = await startMfaSetupForPendingSession({ userId: user.id });
  assert.equal(setup.ok, true);
  if (!setup.ok) throw new Error("MFA setup failed");
  const verified = await verifyMfaCode({
    token: result.token,
    code: hotp(setup.secret, currentTotpStep()),
  });
  assert.equal(verified.ok, true);
  if (!verified.ok) throw new Error("MFA verify failed");
  const ctx = await resolveAuthContextFromToken(result.token);
  assert.ok(ctx, "MFA login context");
  return ctx;
}

async function makeAsset(
  suffix: string,
  building: "A" | "B",
  options: { status?: "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED"; createdAt?: Date; retiredAt?: Date | null } = {},
) {
  return prisma.asset.create({
    data: {
      assetCode: `${tag}-${suffix}`,
      assetName: `RP Asset ${suffix} ${tag}`,
      equipmentTypeId: type.id,
      categoryId: category.id,
      divisionId: division.id,
      buildingId: building === "A" ? buildingA.id : buildingB.id,
      floorId: building === "A" ? floorA.id : floorB.id,
      roomId: building === "A" ? roomA.id : roomB.id,
      status: options.status ?? "ACTIVE",
      createdAt: options.createdAt ?? wib(2026, 1, 10, 9),
      ...(options.retiredAt !== undefined ? { retiredAt: options.retiredAt } : {}),
    },
  });
}

before(async () => {
  if (!isTestDb) return;
  const roles = await prisma.role.findMany({ select: { id: true, code: true } });
  roleIdByCode = Object.fromEntries(roles.map((role) => [role.code, role.id]));
  for (const code of ROLES) assert.ok(roleIdByCode[code], `missing role ${code}; run seed first`);
  passwordHash = await hashPassword(PASSWORD);

  buildingA = await prisma.building.create({
    data: { buildingCode: `${tag}-BA`, buildingName: `RP Building A ${tag}` },
  });
  buildingB = await prisma.building.create({
    data: { buildingCode: `${tag}-BB`, buildingName: `RP Building B ${tag}` },
  });
  floorA = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${tag}-FA`, floorName: `RP Floor A ${tag}` },
  });
  floorB = await prisma.floor.create({
    data: { buildingId: buildingB.id, floorCode: `${tag}-FB`, floorName: `RP Floor B ${tag}` },
  });
  roomA = await prisma.room.create({
    data: { floorId: floorA.id, roomCode: `${tag}-RA`, roomName: `RP Room A ${tag}` },
  });
  roomB = await prisma.room.create({
    data: { floorId: floorB.id, roomCode: `${tag}-RB`, roomName: `RP Room B ${tag}` },
  });
  category = await prisma.assetCategory.create({
    data: { categoryCode: `${tag}-CAT`, categoryName: `RP Category ${tag}` },
  });
  type = await prisma.equipmentType.create({
    data: {
      equipmentTypeCode: `${tag}-T`,
      equipmentTypeName: `RP Type ${tag}`,
      equipmentFamily: "RP_FAMILY",
    },
  });
  division = await prisma.division.create({
    data: { divisionCode: `${tag}-DIV`, divisionName: `RP Division ${tag}` },
  });

  users.admin = await createUser("admin", "ADMIN", []);
  users.chief = await createUser("chief", "CHIEF", []);
  users.bm = await createUser("bm", "BUILDING_MANAGER", [buildingA.id]);
  users.sup = await createUser("sup", "SUPERVISOR", [buildingA.id]);
  users.tech = await createUser("tech", "TECHNICIAN", [buildingA.id]);
  users.tech2 = await createUser("tech2", "TECHNICIAN", [buildingA.id]);
  users.techB = await createUser("techb", "TECHNICIAN", [buildingB.id]);

  for (const key of ["admin", "chief", "bm", "sup", "tech", "tech2", "techB"] as const) {
    ctxs[key] = await loginCtx(users[key]);
  }

  const assetA1 = await makeAsset("A1", "A", { createdAt: wib(2026, 1, 10, 9) });
  const assetA2 = await makeAsset("A2", "A", {
    status: "RETIRED",
    createdAt: wib(2025, 12, 1, 9),
    retiredAt: wib(2026, 1, 15, 10),
  });
  await makeAsset("A3", "A", { status: "OUT_OF_SERVICE", createdAt: wib(2026, 1, 20, 9) });
  const assetB1 = await makeAsset("B1", "B", { createdAt: wib(2026, 1, 12, 9) });

  await prisma.workRequest.createMany({
    data: [
      {
        requesterId: users.admin.id,
        buildingId: buildingA.id,
        floorId: floorA.id,
        roomId: roomA.id,
        assetId: assetA1.id,
        description: `RP WR A1 ${tag}`,
        priority: "MEDIUM",
        status: "NEW",
        triagedAt: wib(2026, 1, 5, 2, 30),
        createdAt: wib(2026, 1, 5, 0, 30),
      },
      {
        requesterId: users.admin.id,
        buildingId: buildingA.id,
        floorId: floorA.id,
        description: `RP WR A2 no asset ${tag}`,
        priority: "HIGH",
        status: "NEW",
        createdAt: wib(2026, 1, 7, 0, 30),
      },
      {
        requesterId: users.admin.id,
        buildingId: buildingB.id,
        floorId: floorB.id,
        assetId: assetB1.id,
        description: `RP WR B1 ${tag}`,
        priority: "LOW",
        status: "NEW",
        createdAt: wib(2026, 1, 6, 0, 30),
      },
    ],
  });

  const wo = (
    suffix: string,
    data: {
      type: "CM" | "PM";
      buildingId: number;
      assetId: number;
      assigneeId?: number | null;
      createdAt: Date;
      startedAt?: Date | null;
      doneAt?: Date | null;
      dueAt?: Date | null;
      closedAt?: Date | null;
      cancelledAt?: Date | null;
      status: "OPEN" | "CLOSED" | "CANCELLED";
      actualCost?: string | null;
      reworkCount?: number;
    },
  ) =>
    prisma.workOrder.create({
      data: {
        type: data.type,
        title: `RP WO ${suffix} ${tag}`,
        assetId: data.assetId,
        buildingId: data.buildingId,
        createdById: users.admin.id,
        assigneeId: data.assigneeId ?? (data.status === "CLOSED" ? users.admin.id : null),
        verifiedById: data.status === "CLOSED" ? users.admin.id : null,
        cancelReason: data.status === "CANCELLED" ? "RP test cancel" : null,
        status: data.status,
        createdAt: data.createdAt,
        startedAt: data.startedAt ?? null,
        doneAt: data.doneAt ?? null,
        dueAt: data.dueAt ?? null,
        closedAt: data.closedAt ?? null,
        cancelledAt: data.cancelledAt ?? null,
        actualCost: data.actualCost === undefined || data.actualCost === null ? null : new Prisma.Decimal(data.actualCost),
        reworkCount: data.reworkCount ?? 0,
      },
    });

  await wo("1", {
    type: "CM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    assigneeId: users.tech.id,
    createdAt: wib(2026, 1, 1, 1),
    startedAt: wib(2026, 1, 1, 2),
    doneAt: wib(2026, 1, 1, 4),
    dueAt: wib(2026, 1, 1, 5),
    closedAt: wib(2026, 1, 1, 6),
    status: "CLOSED",
    actualCost: "100.50",
  });
  await wo("2", {
    type: "CM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    assigneeId: users.tech.id,
    createdAt: wib(2026, 1, 2, 1),
    doneAt: wib(2026, 1, 2, 5),
    dueAt: wib(2026, 1, 2, 3),
    closedAt: wib(2026, 1, 2, 6),
    status: "CLOSED",
    actualCost: null,
    reworkCount: 1,
  });
  await wo("3", {
    type: "CM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    assigneeId: users.tech2.id,
    createdAt: wib(2026, 1, 3, 1),
    startedAt: wib(2026, 1, 3, 2),
    doneAt: wib(2026, 1, 3, 3),
    dueAt: wib(2026, 1, 3, 4),
    closedAt: wib(2026, 1, 3, 4),
    status: "CLOSED",
    actualCost: "50.00",
  });
  await wo("4", {
    type: "PM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    assigneeId: users.tech.id,
    createdAt: wib(2025, 12, 20, 9),
    doneAt: wib(2026, 1, 10, 1),
    dueAt: wib(2026, 1, 10, 2),
    closedAt: wib(2026, 1, 10, 3),
    status: "CLOSED",
  });
  await wo("5", {
    type: "PM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    assigneeId: users.tech2.id,
    createdAt: wib(2025, 12, 20, 9),
    doneAt: wib(2026, 1, 13, 2),
    dueAt: wib(2026, 1, 12, 2),
    closedAt: wib(2026, 1, 13, 3),
    status: "CLOSED",
  });
  await wo("6", {
    type: "PM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    assigneeId: users.tech.id,
    createdAt: wib(2025, 12, 30, 9),
    dueAt: wib(2026, 1, 15, 2),
    status: "OPEN",
  });
  await wo("7", {
    type: "PM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    createdAt: wib(2026, 1, 6, 9),
    dueAt: wib(2026, 1, 16, 2),
    cancelledAt: wib(2026, 1, 15, 2),
    status: "CANCELLED",
  });
  await wo("8", {
    type: "PM",
    buildingId: buildingB.id,
    assetId: assetB1.id,
    createdAt: wib(2025, 12, 20, 9),
    doneAt: wib(2026, 1, 20, 2),
    dueAt: wib(2026, 1, 20, 3),
    closedAt: wib(2026, 1, 20, 4),
    status: "CLOSED",
  });
  await wo("9", {
    type: "CM",
    buildingId: buildingA.id,
    assetId: assetA2.id,
    createdAt: wib(2025, 12, 20, 9),
    doneAt: wib(2026, 2, 5, 2),
    dueAt: wib(2026, 2, 5, 3),
    closedAt: wib(2026, 2, 5, 4),
    status: "CLOSED",
  });
  await wo("10", {
    type: "CM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    createdAt: wib(2026, 1, 20, 9),
    cancelledAt: wib(2026, 1, 21, 9),
    status: "CANCELLED",
  });
  await wo("11", {
    type: "PM",
    buildingId: buildingA.id,
    assetId: assetA1.id,
    createdAt: wib(2026, 12, 1, 9),
    dueAt: wib(2027, 1, 15, 2),
    status: "OPEN",
  });

  const partA = await prisma.sparePart.create({
    data: {
      code: `${tag}-PART-A`,
      name: `RP Part A ${tag}`,
      category: "Bearing",
      unit: "pcs",
      minStock: 5,
      createdById: users.admin.id,
    },
  });
  const partB = await prisma.sparePart.create({
    data: {
      code: `${tag}-PART-B`,
      name: `RP Part B ${tag}`,
      category: "Seal",
      unit: "pcs",
      minStock: 5,
      createdById: users.admin.id,
    },
  });
  await prisma.stockBalance.createMany({
    data: [
      { partId: partA.id, buildingId: buildingA.id, qty: 4, reservedQty: 0 },
      { partId: partB.id, buildingId: buildingB.id, qty: 0, reservedQty: 0 },
    ],
  });
  await prisma.stockMovement.createMany({
    data: [
      {
        partId: partA.id,
        buildingId: buildingA.id,
        type: "IN",
        status: "POSTED",
        qty: 10,
        occurredAt: wib(2026, 1, 5, 9),
        createdById: users.admin.id,
      },
      {
        partId: partA.id,
        buildingId: buildingA.id,
        type: "OUT",
        status: "POSTED",
        qty: -3,
        occurredAt: wib(2026, 1, 6, 9),
        createdById: users.admin.id,
      },
      {
        partId: partA.id,
        buildingId: buildingA.id,
        type: "ADJUST",
        status: "POSTED",
        qty: 1,
        occurredAt: wib(2026, 1, 7, 9),
        createdById: users.admin.id,
      },
      {
        partId: partB.id,
        buildingId: buildingB.id,
        type: "IN",
        status: "POSTED",
        qty: 5,
        occurredAt: wib(2026, 1, 8, 9),
        createdById: users.admin.id,
      },
    ],
  });
});

beforeEach(() => {
  if (!isTestDb) return;
  clearRateLimitStore();
});

after(async () => {
  if (!isTestDb || !buildingA) return;
  try {
    await prisma.stockMovement.deleteMany({ where: { part: { code: { startsWith: tag } } } });
    await prisma.stockBalance.deleteMany({ where: { part: { code: { startsWith: tag } } } });
    await prisma.sparePart.deleteMany({ where: { code: { startsWith: tag } } });
    await prisma.workOrder.deleteMany({ where: { title: { contains: tag } } });
    await prisma.workRequest.deleteMany({ where: { description: { contains: tag } } });
    await prisma.auditLog.deleteMany({
      where: { OR: [{ actorUserId: { in: userIds } }, { entityType: "reports" }] },
    });
    await prisma.sessionEvent.deleteMany({ where: { session: { userId: { in: userIds } } } });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.securityEvent.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.loginAttempt.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.asset.deleteMany({ where: { assetCode: { startsWith: tag } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.room.deleteMany({ where: { roomCode: { startsWith: tag } } });
    await prisma.floor.deleteMany({ where: { floorCode: { startsWith: tag } } });
    await prisma.building.deleteMany({ where: { buildingCode: { startsWith: tag } } });
    await prisma.assetCategory.deleteMany({ where: { categoryCode: { startsWith: tag } } });
    await prisma.equipmentType.deleteMany({ where: { equipmentTypeCode: { startsWith: tag } } });
    await prisma.division.deleteMany({ where: { divisionCode: { startsWith: tag } } });
  } finally {
    await prisma.$disconnect();
  }
});

test("REPORT-RBAC-101: real login DB report:* matrix matches role matrix; no fallback", { skip }, async () => {
  const dbPermissions = await prisma.permission.findMany({
    where: { code: { in: [...REPORT_PERMISSIONS] } },
    select: { code: true },
  });
  assert.equal(dbPermissions.length, REPORT_PERMISSIONS.length, "run report permission migration on test DB");

  for (const key of ["admin", "chief", "bm", "sup", "tech"] as const) {
    const role = ctxs[key].role;
    const expected = [...REPORT_PERMISSION_MATRIX[role]].sort();
    const actual = ctxs[key].permissions.filter((code) => code.startsWith("report:")).sort();
    assert.deepEqual(actual, expected, `${role} login report:* matrix`);
    for (const code of REPORT_PERMISSIONS) {
      assert.equal(hasPermission(ctxs[key], code), expected.includes(code), `${role} ${code}`);
    }
    assert.equal(hasPermission(ctxs[key], "report:unknown"), false);
    assert.equal(hasPermission(ctxs[key], "report:*"), false);
  }
  for (const role of ROLES) {
    const stripped = ctxs.admin;
    const ctx = { ...stripped, role, permissions: ROLE_PERMISSIONS[role].filter((code) => !code.startsWith("report:")) };
    for (const code of REPORT_PERMISSIONS) {
      assert.equal(hasPermission(ctx, code), false, `${role} no fallback ${code}`);
    }
  }
});

test("REPORT-SCOPE-101: Supervisor A sees only building A on assets/WO/WR reports", { skip }, async () => {
  const assets = await runReport("assets-summary", ctxs.sup, filters);
  const assetSummary = Object.fromEntries(assets.data.summary.map((m) => [m.key, m.value]));
  assert.equal(assetSummary.total, 3);
  assert.equal(assetSummary.added, 2);
  assert.equal(assetSummary.retiredInPeriod, 1);
  const assetRows = assets.data.tables.find((t) => t.name === "by-building")!.rows;
  assert.equal(assetRows.length, 1);
  assert.ok(!JSON.stringify(assetRows).includes(tag + "-BB"));

  const wos = await runReport("wo-summary", ctxs.sup, filters);
  const woSummary = Object.fromEntries(wos.data.summary.map((m) => [m.key, m.value]));
  assert.equal(woSummary.created, 5);
  assert.equal(woSummary.closed, 5);
  assert.equal(woSummary.cancelled, 2);
  assert.equal(woSummary.completionRate, 100);
  assert.equal(woSummary.onTimeCount, 3);
  assert.ok(!JSON.stringify(wos.data.tables).includes(tag + "-BB"));

  const wrs = await runReport("wr-summary", ctxs.sup, filters);
  const wrSummary = Object.fromEntries(wrs.data.summary.map((m) => [m.key, m.value]));
  assert.equal(wrSummary.created, 2);
  assert.equal(wrSummary.triageMean, 2);
});

test("REPORT-SCOPE-102: building B filter by Supervisor A yields empty, not B data", { skip }, async () => {
  const result = await runReport("assets-summary", ctxs.sup, { ...filters, buildingId: buildingB.id });
  const summary = Object.fromEntries(result.data.summary.map((m) => [m.key, m.value]));
  assert.equal(summary.total, 0);
  assert.deepEqual(result.data.tables[0].rows, []);
  const wos = await runReport("wo-summary", ctxs.sup, { ...filters, buildingId: buildingB.id });
  assert.equal(wos.data.summary.find((m) => m.key === "created")!.value, 0);
});

test("REPORT-SCOPE-103: Admin is global; BM and tech scopes match their modules", { skip }, async () => {
  const adminA = await runReport("assets-summary", ctxs.admin, { ...filters, buildingId: buildingA.id });
  assert.equal(adminA.data.summary.find((m) => m.key === "total")!.value, 3);
  const adminB = await runReport("assets-summary", ctxs.admin, { ...filters, buildingId: buildingB.id });
  assert.equal(adminB.data.summary.find((m) => m.key === "total")!.value, 1);
  const bm = await runReport("assets-summary", ctxs.bm, filters);
  assert.equal(bm.data.summary.find((m) => m.key === "total")!.value, 3);
  const techCatalog = listReportCatalog(ctxs.tech).map((item) => item.key);
  assert.deepEqual(techCatalog, ["performance"]);
  await assert.rejects(() => runReport("wo-summary", ctxs.tech, filters), /izin/i);
});

test("REPORT-METRIC-101: WO summary, backlog, and times match fixture values", { skip }, async () => {
  const summary = await runReport("wo-summary", ctxs.sup, filters);
  assert.equal(summary.data.summary.find((m) => m.key === "onTimeRate")!.value, 60);
  const backlog = await runReport("wo-backlog", ctxs.sup, filters);
  const bSummary = Object.fromEntries(backlog.data.summary.map((m) => [m.key, m.value]));
  assert.equal(bSummary.openAtT, 2);
  assert.equal(bSummary.bucket31_90, 2);
  assert.equal(bSummary.overdueNow, 1);
  const overdue = backlog.data.tables.find((t) => t.name === "overdue")!.rows;
  assert.equal(overdue.length, 1);
  assert.ok(String(overdue[0].title).includes(tag));

  const times = await runReport("wo-times", ctxs.sup, filters);
  const t = Object.fromEntries(times.data.summary.map((m) => [m.key, m.value]));
  assert.equal(t.mttrN, 3);
  assert.equal(t.mttrMean, 3);
  assert.equal(t.mttrMedian, 3);
  assert.equal(t.responseMean, 1);
  assert.equal(t.workMean, 1.5);
  assert.ok(times.meta.notes.some((note) => note.includes("tanpa started_at")));
});

test("REPORT-METRIC-102: PM compliance and overdue use WO PM population", { skip }, async () => {
  const result = await runReport("pm-compliance", ctxs.sup, filters);
  const s = Object.fromEntries(result.data.summary.map((m) => [m.key, m.value]));
  assert.equal(s.due, 3);
  assert.equal(s.onTime, 1);
  assert.equal(s.late, 1);
  assert.equal(s.missed, 1);
  assert.equal(s.compliance, 33.33);
  assert.equal(s.cancelled, 1);

  const future = await runReport("pm-compliance", ctxs.sup, {
    ...filters,
    from: "2026-12-01",
    to: "2027-01-31",
  });
  const fs = Object.fromEntries(future.data.summary.map((m) => [m.key, m.value]));
  assert.equal(fs.due, 0);
  assert.equal(fs.compliance, null);

  const overdue = await runReport("pm-overdue", ctxs.sup, filters);
  assert.equal(overdue.data.summary.find((m) => m.key === "total")!.value, 1);
  const rows = overdue.data.tables[0].rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "OPEN");
});

test("REPORT-METRIC-103: cost uses Decimal strings and separates WOs without cost", { skip }, async () => {
  const result = await runReport("cost", ctxs.sup, filters);
  const s = Object.fromEntries(result.data.summary.map((m) => [m.key, m.value]));
  assert.equal(s.totalCost, "150.50");
  assert.equal(s.woWithCost, 2);
  assert.equal(s.woWithoutCost, 3);
  assert.equal(s.avgCost, "75.25");
  assert.equal(typeof s.totalCost, "string");
  const top = result.data.tables.find((t) => t.name === "by-asset")!.rows;
  assert.equal(top.length, 1);
  assert.equal(top[0].total, "150.50");
  assert.equal(result.meta.definitionVersion, "1.0.0");
});

test("REPORT-METRIC-104: repeat failures threshold and cancelled exclusion", { skip }, async () => {
  const three = await runReport("repeat-failures", ctxs.sup, { ...filters, minCount: 3 });
  assert.equal(three.data.summary.find((m) => m.key === "assets")!.value, 1);
  const four = await runReport("repeat-failures", ctxs.sup, { ...filters, minCount: 4 });
  assert.equal(four.data.summary.find((m) => m.key === "assets")!.value, 0);
  const table = three.data.tables[0].rows;
  assert.equal(table[0].count, 3);
  assert.ok(String(table[0].asset).includes(`${tag}-A1`));
});

test("REPORT-METRIC-105: performance is self-only for technicians and marks low samples", { skip }, async () => {
  const admin = await runReport("performance", ctxs.sup, filters);
  const adminRows = admin.data.tables[0].rows;
  assert.equal(adminRows.length, 2);
  const tech = adminRows.find((row) => row.technician === `RP tech ${tag}`)!;
  assert.equal(tech.completed, 3);
  assert.equal(tech.onTime, 66.67);
  assert.equal(tech.noRework, 66.67);
  assert.equal(tech.medianWorkHours, 2);
  assert.equal(tech.active, 1);
  assert.equal(tech.lowSample, true);

  const self = await runReport("performance", ctxs.tech, filters);
  const selfRows = self.data.tables[0].rows;
  assert.equal(selfRows.length, 1);
  assert.equal(selfRows[0].technician, `RP tech ${tag}`);
  assert.ok(self.meta.notes.some((note) => note.includes("hanya dapat melihat kinerjanya sendiri")));
});

test("REPORT-INV-101: inventory movements and critical stock stay in scope", { skip }, async () => {
  const movements = await runReport("inventory-movements", ctxs.sup, filters);
  const s = Object.fromEntries(movements.data.summary.map((m) => [m.key, m.value]));
  assert.equal(s.in, 10);
  assert.equal(s.out, 3);
  assert.equal(s.adjust, 1);
  assert.equal(s.movements, 3);
  assert.ok(!JSON.stringify(movements.data.tables).includes(tag + "-PART-B"));

  const critical = await runReport("inventory-critical", ctxs.sup, filters);
  const rows = critical.data.tables[0].rows;
  assert.equal(rows.length, 1);
  assert.ok(String(rows[0].part).includes(tag + "-PART-A"));
  assert.equal(rows[0].status, "LOW_STOCK");
  assert.equal(rows[0].deficit, 1);
});

test("REPORT-VALID-101: floor must belong to building; unknown key is 404", { skip }, async () => {
  await assert.rejects(
    () => runReport("assets-summary", ctxs.sup, { ...filters, buildingId: buildingA.id, floorId: floorB.id }),
    (error: unknown) => (error as { code?: string }).code === "INVALID_INPUT",
  );
  await assert.rejects(
    () => runReport("does-not-exist", ctxs.sup, filters),
    (error: unknown) => (error as { code?: string }).code === "NOT_FOUND",
  );
  const ok = await runReport("assets-summary", ctxs.sup, {
    ...filters,
    buildingId: buildingA.id,
    floorId: floorA.id,
  });
  assert.equal(ok.data.summary.find((m) => m.key === "total")!.value, 3);
});

test("REPORT-EXPORT-101: CSV export audits before returning a file; technician denied", { skip }, async () => {
  const before = await prisma.auditLog.count({
    where: { action: "REPORT_EXPORT", entityType: "reports", actorUserId: ctxs.sup.userId },
  });
  const result = await exportReportCsv("wo-summary", ctxs.sup, filters);
  assert.equal(result.table, "by-type");
  assert.equal(result.filename, "report-wo-summary-2026-01-01_2026-01-31.csv");
  assert.equal(result.csv.charCodeAt(0), 0xfeff);
  const afterCount = await prisma.auditLog.count({
    where: { action: "REPORT_EXPORT", entityType: "reports", actorUserId: ctxs.sup.userId },
  });
  assert.equal(afterCount, before + 1);
  const audit = await prisma.auditLog.findFirst({
    where: { action: "REPORT_EXPORT", entityType: "reports", actorUserId: ctxs.sup.userId },
    orderBy: { id: "desc" },
  });
  assert.ok(audit);
  assert.equal(audit.entityId, "wo-summary");
  await assert.rejects(
    () => exportReportCsv("wo-summary", ctxs.tech, filters),
    (error: unknown) => (error as { code?: string }).code === "FORBIDDEN",
  );
});

test("REPORT-AUDIT-101: sensitive reports write REPORT_VIEW; others do not", { skip }, async () => {
  const start = await prisma.auditLog.count({
    where: { action: "REPORT_VIEW", entityType: "reports", actorUserId: ctxs.sup.userId },
  });
  await runReport("cost", ctxs.sup, filters);
  await runReport("performance", ctxs.sup, filters);
  const afterSensitive = await prisma.auditLog.count({
    where: { action: "REPORT_VIEW", entityType: "reports", actorUserId: ctxs.sup.userId },
  });
  assert.equal(afterSensitive, start + 2);
  await runReport("wo-summary", ctxs.sup, filters);
  const afterNormal = await prisma.auditLog.count({
    where: { action: "REPORT_VIEW", entityType: "reports", actorUserId: ctxs.sup.userId },
  });
  assert.equal(afterNormal, afterSensitive);
});

test("REPORT-SEC-101: report transaction is read-only", { skip }, async () => {
  await assert.rejects(() =>
    runInReportTransaction((tx) =>
      tx.building.create({ data: { buildingCode: `${tag}-NOPE`, buildingName: "Nope" } }),
    ),
  );
  const created = await prisma.building.findFirst({ where: { buildingCode: `${tag}-NOPE` } });
  assert.equal(created, null);
});

test("REPORT-SEC-102: statement timeout maps to REPORT_TIMEOUT (503)", { skip }, async () => {
  await assert.rejects(
    () =>
      runInReportTransaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '50ms'`;
        await tx.$queryRaw`SELECT pg_sleep(0.2)`;
        return null;
      }),
    (error: unknown) =>
      error instanceof ReportError &&
      error.code === "REPORT_TIMEOUT" &&
      error.status === 503,
  );
});

test("REPORT-CONSIST-101: total equals detail sums within a report", { skip }, async () => {
  const assets = await runReport("assets-summary", ctxs.admin, filters);
  const summary = Object.fromEntries(assets.data.summary.map((m) => [m.key, m.value]));
  const rows = assets.data.tables.find((t) => t.name === "by-building")!.rows;
  const total = rows.reduce((sum, row) => sum + Number(row.total), 0);
  assert.equal(total, summary.total);
  const categories = assets.data.tables.find((t) => t.name === "by-category")!.rows;
  const catTotal = categories.reduce((sum, row) => sum + Number(row.total), 0);
  assert.equal(catTotal, summary.total);
});
