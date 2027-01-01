import "dotenv/config";
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { prisma } from "../../lib/prisma";
import { hashPassword } from "../../lib/auth/password";
import { buildAuthContext, resolveAuthContextFromToken, sessionUserInclude } from "../../lib/auth/session";
import { login } from "../../lib/auth/login";
import { startMfaSetupForPendingSession, verifyMfaCode } from "../../lib/auth/account";
import { currentTotpStep, hotp } from "../../lib/auth/mfa";
import { clearRateLimitStore } from "../../lib/security/rate-limit";
import { hasPermission } from "../../lib/authorization/access-control";
import {
  PM_PERMISSIONS,
  PM_PERMISSION_MATRIX,
  ROLE_PERMISSIONS,
  ROLES,
  type RoleCode,
} from "../../lib/authorization/permissions";
import type { AuthContext } from "../../lib/types/auth";
import {
  createScheduleSchema,
  createTemplateSchema,
  rescheduleSchema,
} from "../../lib/pm/schemas";
import {
  approveSchedule,
  createSchedule,
  createTemplate,
  createTemplateVersion,
  generateDue,
  getPmStats,
  getSchedule,
  getTemplate,
  listMaintenanceHistory,
  listSchedules,
  publishTemplate,
  rejectSchedule,
  rescheduleSchedule,
  updateSchedule,
  updateTemplate,
} from "../../lib/pm/service";
import { addFrequency, parsePmDate } from "../../lib/pm/rules";
import { transitionWo } from "../../lib/work-orders/service";
import type { PmScheduleListFilters } from "../../lib/pm/schemas";

const dbUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
const isTestDb = /(?:^|[/:])engineer_pu_test(?:\?|$)/.test(dbUrl);
const skip = !isTestDb;

const PASSWORD = "KudaTerbang!2026";
const tag = `pm${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const originalEnv = {
  WO_APPROVAL_CHIEF_ABOVE: process.env.WO_APPROVAL_CHIEF_ABOVE,
  WO_APPROVAL_BM_ABOVE: process.env.WO_APPROVAL_BM_ABOVE,
};

type FixtureUser = { id: number; email: string; username: string };
type UserKey = "admin" | "chief" | "bm" | "sup" | "tech" | "tech2" | "techB" | "bmB";

let buildingA: { id: number };
let buildingB: { id: number };
let floorA: { id: number };
let floorB: { id: number };
let roomA: { id: number };
let roomB: { id: number };
let category: { id: number };
let type1: { id: number };
let type2: { id: number };
let division: { id: number };
let roleIdByCode: Record<string, number> = {};
let passwordHash = "";
const userIds: number[] = [];
const users: Record<UserKey, FixtureUser> = {} as never;
const ctxs: Record<"admin" | "chief" | "bm" | "sup" | "tech" | "tech2" | "techB" | "bmB", AuthContext> =
  {} as never;
let assetSeq = 0;

const baseFilters: PmScheduleListFilters = {
  sort: "nextDue",
  order: "asc",
  page: 1,
  pageSize: 100,
};

function wibDate(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function makeAsset(options: { building?: "A" | "B"; typeId?: number; status?: string } = {}) {
  const building = options.building ?? "A";
  return prisma.asset.create({
    data: {
      assetCode: `${tag}-AST-${++assetSeq}`,
      assetName: `PM Asset ${tag} ${assetSeq}`,
      equipmentTypeId: options.typeId ?? type1.id,
      categoryId: category.id,
      divisionId: division.id,
      buildingId: building === "A" ? buildingA.id : buildingB.id,
      floorId: building === "A" ? floorA.id : floorB.id,
      roomId: building === "A" ? roomA.id : roomB.id,
      status: (options.status ?? "ACTIVE") as "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED",
    },
  });
}

async function createUser(
  suffix: string,
  role: RoleCode,
  buildingIds: number[],
): Promise<FixtureUser> {
  const user = await prisma.user.create({
    data: {
      employeeCode: `PM-${tag}-${suffix}`.toUpperCase(),
      name: `PM ${suffix} ${tag}`,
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
  const result = await login({
    identifier: user.email,
    password: PASSWORD,
    ipAddress: "198.51.100.40",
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

function makeCtx(role: RoleCode, userId: number, buildingIds: number[]): AuthContext {
  return {
    sessionId: 0,
    userId,
    employeeCode: `PM-${tag}-${role}`,
    name: `${role} ${tag}`,
    email: `${tag}.${role.toLowerCase()}@example.test`,
    username: `${tag}.${role.toLowerCase()}`,
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    globalBuildingScope: role === "ADMIN" || role === "CHIEF",
    buildingIds,
    familyRestrictions: [],
    mfaVerified: true,
    rememberMe: false,
  };
}

async function createPublishedTemplate(
  actor: AuthContext,
  options: {
    code?: string;
    equipmentTypeId?: number;
    requiresShutdown?: boolean;
    operationalImpact?: boolean;
    itemCount?: number;
  } = {},
) {
  const code = options.code ?? `PM-${tag}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const created = await createTemplate(
    actor,
    createTemplateSchema.parse({
      code,
      name: `Template ${code}`,
      equipmentTypeId: options.equipmentTypeId ?? type1.id,
      maintenanceType: "PREVENTIVE",
      priority: "MEDIUM",
      requiresShutdown: options.requiresShutdown ?? false,
      operationalImpact: options.operationalImpact ?? false,
      items: Array.from({ length: options.itemCount ?? 2 }, (_, index) => ({
        title: `Checklist ${index + 1}`,
        itemType: index === 0 ? "PASS_FAIL" : "NUMERIC",
        unit: index === 0 ? null : "bar",
        minValue: index === 0 ? null : "1.0",
        maxValue: index === 0 ? null : "10.0",
      })),
    }),
  );
  assert.equal(created.ok, true, JSON.stringify(!created.ok ? created : ""));
  if (!created.ok) throw new Error("createTemplate failed");
  const published = await publishTemplate(actor, created.data.id, { updatedAt: created.data.updatedAt });
  assert.equal(published.ok, true, JSON.stringify(!published.ok ? published : ""));
  if (!published.ok) throw new Error("publishTemplate failed");
  return published.data;
}

before(async () => {
  if (!isTestDb) return;
  process.env.WO_APPROVAL_CHIEF_ABOVE = "1000000";
  process.env.WO_APPROVAL_BM_ABOVE = "5000000";
  const roles = await prisma.role.findMany({ select: { id: true, code: true } });
  roleIdByCode = Object.fromEntries(roles.map((r) => [r.code, r.id]));
  for (const code of ROLES) assert.ok(roleIdByCode[code], `missing role ${code}; run seed first`);
  passwordHash = await hashPassword(PASSWORD);

  buildingA = await prisma.building.create({
    data: { buildingCode: `${tag}-BA`, buildingName: `PM Building A ${tag}` },
  });
  buildingB = await prisma.building.create({
    data: { buildingCode: `${tag}-BB`, buildingName: `PM Building B ${tag}` },
  });
  floorA = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${tag}-FA`, floorName: `PM Floor A ${tag}` },
  });
  floorB = await prisma.floor.create({
    data: { buildingId: buildingB.id, floorCode: `${tag}-FB`, floorName: `PM Floor B ${tag}` },
  });
  roomA = await prisma.room.create({
    data: { floorId: floorA.id, roomCode: `${tag}-RA`, roomName: `PM Room A ${tag}` },
  });
  roomB = await prisma.room.create({
    data: { floorId: floorB.id, roomCode: `${tag}-RB`, roomName: `PM Room B ${tag}` },
  });
  category = await prisma.assetCategory.create({
    data: { categoryCode: `${tag}-CAT`, categoryName: `PM Category ${tag}` },
  });
  type1 = await prisma.equipmentType.create({
    data: {
      equipmentTypeCode: `${tag}-T1`,
      equipmentTypeName: `PM Type 1 ${tag}`,
      equipmentFamily: "PM_TEST_FAMILY",
    },
  });
  type2 = await prisma.equipmentType.create({
    data: {
      equipmentTypeCode: `${tag}-T2`,
      equipmentTypeName: `PM Type 2 ${tag}`,
      equipmentFamily: "PM_TEST_FAMILY",
    },
  });
  division = await prisma.division.create({
    data: { divisionCode: `${tag}-DIV`, divisionName: `PM Division ${tag}` },
  });

  users.admin = await createUser("admin", "ADMIN", []);
  users.chief = await createUser("chief", "CHIEF", []);
  users.bm = await createUser("bm", "BUILDING_MANAGER", [buildingA.id]);
  users.bmB = await createUser("bmb", "BUILDING_MANAGER", [buildingB.id]);
  users.sup = await createUser("sup", "SUPERVISOR", [buildingA.id]);
  users.tech = await createUser("tech", "TECHNICIAN", [buildingA.id]);
  users.tech2 = await createUser("tech2", "TECHNICIAN", [buildingA.id]);
  users.techB = await createUser("techb", "TECHNICIAN", [buildingB.id]);

  for (const key of ["admin", "chief", "bm", "bmB", "sup", "tech", "tech2", "techB"] as const) {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: users[key].id },
      include: sessionUserInclude.user.include,
    });
    const ctx = buildAuthContext(
      { id: 0, mfaVerifiedAt: new Date(), rememberMe: false },
      user,
    );
    assert.ok(ctx);
    ctxs[key] = ctx;
  }
});

beforeEach(() => {
  if (!isTestDb) return;
  process.env.WO_APPROVAL_CHIEF_ABOVE = "1000000";
  process.env.WO_APPROVAL_BM_ABOVE = "5000000";
  clearRateLimitStore();
});

after(async () => {
  if (!isTestDb || !buildingA) return;
  try {
    const schedules = await prisma.pmSchedule.findMany({
      where: { buildingId: { in: [buildingA.id, buildingB.id] } },
      select: { id: true },
    });
    const scheduleIds = schedules.map((row) => row.id);
    const wos = await prisma.workOrder.findMany({
      where: {
        OR: [
          { createdById: { in: userIds } },
          ...(scheduleIds.length ? [{ pmScheduleId: { in: scheduleIds } }] : []),
        ],
      },
      select: { id: true },
    });
    const woIds = wos.map((row) => row.id);
    if (woIds.length > 0) {
      await prisma.woApproval.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.woStatusLog.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.woTask.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.woAttachment.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.workOrder.deleteMany({ where: { id: { in: woIds } } });
    }
    if (scheduleIds.length > 0) {
      await prisma.pmScheduleLog.deleteMany({ where: { scheduleId: { in: scheduleIds } } });
      await prisma.pmSchedule.deleteMany({ where: { id: { in: scheduleIds } } });
    }
    const templates = await prisma.pmTemplate.findMany({
      where: { code: { contains: tag, mode: "insensitive" } },
      select: { id: true },
    });
    if (templates.length > 0) {
      const ids = templates.map((row) => row.id);
      await prisma.pmTemplateItem.deleteMany({ where: { templateId: { in: ids } } });
      await prisma.pmTemplate.deleteMany({ where: { id: { in: ids } } });
    }
    const assets = await prisma.asset.findMany({
      where: { assetCode: { startsWith: tag } },
      select: { id: true },
    });
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { actorUserId: { in: userIds } },
          { entityType: { in: ["pm_templates", "pm_schedules"] } },
          ...(woIds.length
            ? [{ entityType: "work_orders", entityId: { in: woIds.map(String) } }]
            : []),
          ...(assets.length
            ? [{ entityType: "assets", entityId: { in: assets.map((row) => String(row.id)) } }]
            : []),
        ],
      },
    });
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
    process.env.WO_APPROVAL_CHIEF_ABOVE = originalEnv.WO_APPROVAL_CHIEF_ABOVE;
    process.env.WO_APPROVAL_BM_ABOVE = originalEnv.WO_APPROVAL_BM_ABOVE;
    await prisma.$disconnect();
  }
});

// ---------------------------------------------------------------------------
// RBAC / authz / scope (real login + DB)
// ---------------------------------------------------------------------------

test("PM-RBAC-001: real login DB pm:* matrix matches role matrix; no fallback", { skip }, async () => {
  const dbPermissions = await prisma.permission.findMany({
    where: { code: { in: [...PM_PERMISSIONS] } },
    select: { code: true },
  });
  assert.equal(dbPermissions.length, PM_PERMISSIONS.length, "all 7 pm:* codes exist in DB");

  const roleForUser: Record<UserKey, RoleCode> = {
    admin: "ADMIN",
    chief: "CHIEF",
    bm: "BUILDING_MANAGER",
    bmB: "BUILDING_MANAGER",
    sup: "SUPERVISOR",
    tech: "TECHNICIAN",
    tech2: "TECHNICIAN",
    techB: "TECHNICIAN",
  };
  const loginKeys = ["admin", "chief", "bm", "sup", "tech"] as const;
  for (const key of loginKeys) {
    const role = roleForUser[key];
    const ctx = await loginCtx(users[key]);
    assert.equal(ctx.role, role);
    const expected = [...PM_PERMISSION_MATRIX[role]].sort();
    const actual = ctx.permissions.filter((code) => code.startsWith("pm:")).sort();
    assert.deepEqual(actual, expected, `${role} login pm:* matrix`);
    for (const code of PM_PERMISSIONS) {
      assert.equal(hasPermission(ctx, code), expected.includes(code), `${role} ${code}`);
    }
    assert.equal(hasPermission(ctx, "pm:unknown"), false);
    assert.equal(hasPermission(ctx, "pm:*"), false);
  }

  // Missing pm:* in ctx => deny, no fallback to legacy maintenance.* permissions.
  for (const role of ROLES) {
    const stripped = makeCtx(role, 1, []);
    stripped.permissions = stripped.permissions.filter((code) => !code.startsWith("pm:"));
    for (const code of PM_PERMISSIONS) {
      assert.equal(hasPermission(stripped, code), false, `${role} no fallback ${code}`);
    }
  }

  const migrationSql = await readFile(
    "prisma/migrations/20261226000300_pm_permissions/migration.sql",
    "utf8",
  );
  assert.ok(!/DELETE\s+FROM\s+"?permissions/i.test(migrationSql));
  assert.ok(!/TRUNCATE/i.test(migrationSql));
  assert.ok(migrationSql.includes("ON CONFLICT"));
});

test("PM-AUTHZ-001: service permissions deny by default and BM cannot mutate", { skip }, async () => {
  const template = await createPublishedTemplate(ctxs.chief);
  const asset = await makeAsset();

  const noPm = { ...ctxs.chief, permissions: ctxs.chief.permissions.filter((c) => !c.startsWith("pm:")) };
  const listDenied = await listSchedules(noPm, baseFilters);
  assert.equal(listDenied.ok, false);
  if (!listDenied.ok) assert.equal(listDenied.code, "FORBIDDEN");

  const techCreate = await createSchedule(ctxs.tech, {
    templateId: template.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(1),
  });
  assert.equal(techCreate.ok, false);
  if (!techCreate.ok) assert.equal(techCreate.code, "FORBIDDEN");

  const bmCreate = await createSchedule(ctxs.bm, {
    templateId: template.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(1),
  });
  assert.equal(bmCreate.ok, false);
  if (!bmCreate.ok) assert.equal(bmCreate.code, "FORBIDDEN");

  const adminTemplate = await createTemplate(
    ctxs.bm,
    createTemplateSchema.parse({ code: `BM-${tag}`, name: "BM template", equipmentTypeId: type1.id }),
  );
  assert.equal(adminTemplate.ok, false);
  if (!adminTemplate.ok) assert.equal(adminTemplate.code, "FORBIDDEN");

  const adminApprove = await approveSchedule(ctxs.admin, 1, { updatedAt: new Date().toISOString() });
  assert.equal(adminApprove.ok, false);
  if (!adminApprove.ok) assert.equal(adminApprove.code, "FORBIDDEN");

  const supGenerate = await generateDue(ctxs.sup, {});
  assert.equal(supGenerate.ok, false);
  if (!supGenerate.ok) assert.equal(supGenerate.code, "FORBIDDEN");

  const strictTemplate = createTemplateSchema.safeParse({
    code: "X1",
    name: "Strict test",
    equipmentTypeId: type1.id,
    extra: "rejected",
  });
  assert.equal(strictTemplate.success, false);
  const strictSchedule = createScheduleSchema.safeParse({
    templateId: template.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(1),
    extra: "rejected",
  });
  assert.equal(strictSchedule.success, false);
  const missingReason = rescheduleSchema.safeParse({
    nextDue: wibDate(2),
    updatedAt: new Date().toISOString(),
  });
  assert.equal(missingReason.success, false);
});

test("PM-SCOPE-001: technician own-assigned only; BM/supervisor building scope; out-of-scope 404", { skip }, async () => {
  const template = await createPublishedTemplate(ctxs.chief);
  const assetA = await makeAsset();
  const assetB = await makeAsset({ building: "B" });

  const schedA = await createSchedule(ctxs.chief, {
    templateId: template.id,
    assetId: assetA.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(2),
    assignedToId: users.tech.id,
  });
  assert.equal(schedA.ok, true, JSON.stringify(!schedA.ok ? schedA : ""));
  if (!schedA.ok) return;
  const schedB = await createSchedule(ctxs.chief, {
    templateId: template.id,
    assetId: assetB.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(2),
    assignedToId: users.techB.id,
  });
  assert.equal(schedB.ok, true);
  if (!schedB.ok) return;
  // Same building A, assigned to another technician: tech must not see it.
  const schedTech2 = await createSchedule(ctxs.chief, {
    templateId: template.id,
    assetId: assetA.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(3),
    assignedToId: users.tech2.id,
  });
  assert.equal(schedTech2.ok, true);
  if (!schedTech2.ok) return;

  const techList = await listSchedules(ctxs.tech, baseFilters);
  assert.equal(techList.ok, true);
  if (techList.ok) {
    const ids = techList.data.rows.map((row) => row.id);
    assert.ok(ids.includes(schedA.data.id));
    assert.ok(!ids.includes(schedB.data.id));
    assert.ok(!ids.includes(schedTech2.data.id));
  }
  const techOther = await getSchedule(ctxs.tech, schedTech2.data.id);
  assert.equal(techOther.ok, false);
  if (!techOther.ok) assert.equal(techOther.code, "NOT_FOUND");
  const techB = await getSchedule(ctxs.tech, schedB.data.id);
  assert.equal(techB.ok, false);
  if (!techB.ok) assert.equal(techB.code, "NOT_FOUND");

  const bmOther = await getSchedule(ctxs.bm, schedB.data.id);
  assert.equal(bmOther.ok, false);
  if (!bmOther.ok) assert.equal(bmOther.code, "NOT_FOUND");
  const bmUpdate = await updateSchedule(ctxs.bm, schedB.data.id, {
    priority: "HIGH",
    updatedAt: new Date().toISOString(),
  });
  assert.equal(bmUpdate.ok, false);
  if (!bmUpdate.ok) assert.equal(bmUpdate.code, "FORBIDDEN");

  const supOut = await updateSchedule(ctxs.sup, schedB.data.id, {
    priority: "HIGH",
    updatedAt: new Date().toISOString(),
  });
  assert.equal(supOut.ok, false);
  if (!supOut.ok) assert.equal(supOut.code, "NOT_FOUND");
  const supReschedOut = await rescheduleSchedule(ctxs.sup, schedB.data.id, {
    nextDue: wibDate(10),
    reason: "Lintas gedung",
    updatedAt: new Date().toISOString(),
  });
  assert.equal(supReschedOut.ok, false);
  if (!supReschedOut.ok) assert.equal(supReschedOut.code, "NOT_FOUND");

  const bmBApprove = await approveSchedule(ctxs.bm, schedB.data.id, {
    updatedAt: new Date().toISOString(),
  });
  assert.equal(bmBApprove.ok, false);
  if (!bmBApprove.ok) assert.ok(["NOT_FOUND", "APPROVAL_NOT_PENDING"].includes(bmBApprove.code));

  const bmList = await listSchedules(ctxs.bm, baseFilters);
  assert.equal(bmList.ok, true);
  if (bmList.ok) {
    assert.ok(bmList.data.rows.some((row) => row.id === schedA.data.id));
    assert.ok(!bmList.data.rows.some((row) => row.id === schedB.data.id));
  }
});

// ---------------------------------------------------------------------------
// Template lifecycle
// ---------------------------------------------------------------------------

test("PM-INT-001: template create/update/publish immutability/version snapshot", { skip }, async () => {
  const code = `PM-V-${tag}`;
  const created = await createTemplate(
    ctxs.chief,
    createTemplateSchema.parse({
      code: code.toLowerCase(),
      name: "AC Monthly",
      equipmentTypeId: type1.id,
      items: [{ title: "Cek filter", itemType: "PASS_FAIL" }],
    }),
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.data.code, code.toUpperCase());
  assert.equal(created.data.status, "DRAFT");
  assert.equal(created.data.version, 1);

  const duplicate = await createTemplate(
    ctxs.chief,
    createTemplateSchema.parse({ code, name: "Dup", equipmentTypeId: type1.id }),
  );
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, "DUPLICATE_CODE");

  const updated = await updateTemplate(ctxs.chief, created.data.id, {
    name: "AC Monthly Updated",
    items: [
      { title: "Cek filter", instructions: null, itemType: "PASS_FAIL", isRequired: true, unit: null, minValue: null, maxValue: null, expectedObservation: null, safetyInstruction: null },
      { title: "Tekanan", instructions: null, itemType: "NUMERIC", isRequired: true, unit: "bar", minValue: "1", maxValue: "5", expectedObservation: null, safetyInstruction: null },
    ],
    updatedAt: created.data.updatedAt,
  });
  assert.equal(updated.ok, true, JSON.stringify(!updated.ok ? updated : ""));
  if (!updated.ok) return;
  assert.equal(updated.data.items.length, 2);

  const stale = await updateTemplate(ctxs.chief, created.data.id, {
    name: "Stale",
    updatedAt: created.data.updatedAt,
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, "STALE");

  const published = await publishTemplate(ctxs.chief, created.data.id, {
    updatedAt: updated.data.updatedAt,
  });
  assert.equal(published.ok, true);
  if (!published.ok) return;
  assert.equal(published.data.status, "PUBLISHED");

  const locked = await updateTemplate(ctxs.chief, created.data.id, {
    name: "Should fail",
    updatedAt: published.data.updatedAt,
  });
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.code, "TEMPLATE_LOCKED");

  const v2 = await createTemplateVersion(ctxs.chief, created.data.id);
  assert.equal(v2.ok, true);
  if (!v2.ok) return;
  assert.equal(v2.data.version, 2);
  assert.equal(v2.data.status, "DRAFT");
  assert.equal(v2.data.items.length, 2);

  const v2Published = await publishTemplate(ctxs.chief, v2.data.id, {
    updatedAt: v2.data.updatedAt,
  });
  assert.equal(v2Published.ok, true);
  const v1 = await getTemplate(ctxs.chief, created.data.id);
  assert.equal(v1.ok, true);
  if (v1.ok) assert.equal(v1.data.status, "ARCHIVED");

  // Publish requires checklist items.
  const empty = await createTemplate(
    ctxs.chief,
    createTemplateSchema.parse({ code: `PM-E-${tag}`, name: "Empty template", equipmentTypeId: type1.id }),
  );
  assert.equal(empty.ok, true);
  if (empty.ok) {
    const publishEmpty = await publishTemplate(ctxs.chief, empty.data.id, {
      updatedAt: empty.data.updatedAt,
    });
    assert.equal(publishEmpty.ok, false);
    if (!publishEmpty.ok) assert.equal(publishEmpty.code, "INVALID_INPUT");
  }
});

// ---------------------------------------------------------------------------
// Schedule create / approval / asset guards
// ---------------------------------------------------------------------------

test("PM-INT-002: schedule guards, supervisor->chief approval, BM shutdown approval, no self-approval", { skip }, async () => {
  const published = await createPublishedTemplate(ctxs.chief);
  const draft = await createTemplate(
    ctxs.chief,
    createTemplateSchema.parse({ code: `PM-D-${tag}`, name: "Draft", equipmentTypeId: type1.id }),
  );
  assert.equal(draft.ok, true);
  const asset = await makeAsset();
  const oosAsset = await makeAsset({ status: "OUT_OF_SERVICE" });
  const retiredAsset = await makeAsset({ status: "RETIRED" });
  const mismatchAsset = await makeAsset({ typeId: type2.id });

  if (draft.ok) {
    const notPublished = await createSchedule(ctxs.chief, {
      templateId: draft.data.id,
      assetId: asset.id,
      frequencyType: "MONTHLY",
      nextDue: wibDate(1),
    });
    assert.equal(notPublished.ok, false);
    if (!notPublished.ok) assert.equal(notPublished.code, "TEMPLATE_NOT_PUBLISHED");
  }
  for (const badAsset of [oosAsset, retiredAsset]) {
    const guarded = await createSchedule(ctxs.chief, {
      templateId: published.id,
      assetId: badAsset.id,
      frequencyType: "MONTHLY",
      nextDue: wibDate(1),
    });
    assert.equal(guarded.ok, false);
    if (!guarded.ok) assert.equal(guarded.code, "ASSET_NOT_SCHEDULABLE");
  }
  const mismatch = await createSchedule(ctxs.chief, {
    templateId: published.id,
    assetId: mismatchAsset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(1),
  });
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.code, "TEMPLATE_EQUIPMENT_MISMATCH");

  // Supervisor create -> PENDING_APPROVAL, Chief approves.
  const supCreate = await createSchedule(ctxs.sup, {
    templateId: published.id,
    assetId: asset.id,
    frequencyType: "CUSTOM_DAYS",
    frequencyValue: 14,
    nextDue: wibDate(1),
    assignedToId: users.tech.id,
    reason: "Jadwal rutin supervisor",
  });
  assert.equal(supCreate.ok, true, JSON.stringify(!supCreate.ok ? supCreate : ""));
  if (!supCreate.ok) return;
  assert.equal(supCreate.data.status, "PENDING_APPROVAL");
  assert.equal(supCreate.data.pendingRequiresChief, true);
  assert.equal(supCreate.data.pendingRequiresBm, false);

  const bmWrongRole = await approveSchedule(ctxs.bm, supCreate.data.id, {
    updatedAt: supCreate.data.updatedAt,
  });
  assert.equal(bmWrongRole.ok, false);
  if (!bmWrongRole.ok) assert.equal(bmWrongRole.code, "WRONG_APPROVER_ROLE");

  // Self-approval check: requester with approve permission still rejected.
  const selfCtx = makeCtx("SUPERVISOR", users.sup.id, [buildingA.id]);
  selfCtx.permissions = [...selfCtx.permissions, "pm:schedule-approve"];
  const selfApprove = await approveSchedule(selfCtx, supCreate.data.id, {
    updatedAt: supCreate.data.updatedAt,
  });
  assert.equal(selfApprove.ok, false);
  if (!selfApprove.ok) assert.equal(selfApprove.code, "SELF_APPROVAL");

  const approved = await approveSchedule(ctxs.chief, supCreate.data.id, {
    updatedAt: supCreate.data.updatedAt,
    note: "Disetujui Chief",
  });
  assert.equal(approved.ok, true, JSON.stringify(!approved.ok ? approved : ""));
  if (!approved.ok) return;
  assert.equal(approved.data.status, "ACTIVE");
  assert.equal(approved.data.pendingRequiresChief, false);

  // Shutdown/operational impact schedule requires BM approval (Chief cannot self-approve).
  const impactCreate = await createSchedule(ctxs.chief, {
    templateId: published.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(5),
    requiresShutdown: true,
    operationalImpact: true,
  });
  assert.equal(impactCreate.ok, true, JSON.stringify(!impactCreate.ok ? impactCreate : ""));
  if (!impactCreate.ok) return;
  assert.equal(impactCreate.data.status, "PENDING_APPROVAL");
  assert.equal(impactCreate.data.pendingRequiresBm, true);
  assert.equal(impactCreate.data.pendingRequiresChief, false);

  const chiefWrong = await approveSchedule(ctxs.chief, impactCreate.data.id, {
    updatedAt: impactCreate.data.updatedAt,
  });
  assert.equal(chiefWrong.ok, false);
  if (!chiefWrong.ok) assert.equal(chiefWrong.code, "SELF_APPROVAL");

  const bmApproved = await approveSchedule(ctxs.bm, impactCreate.data.id, {
    updatedAt: impactCreate.data.updatedAt,
  });
  assert.equal(bmApproved.ok, true);
  if (bmApproved.ok) assert.equal(bmApproved.data.status, "ACTIVE");

  // Supervisor + shutdown requires both Chief and BM; reject reverts creation to CANCELLED.
  const bothCreate = await createSchedule(ctxs.sup, {
    templateId: published.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(6),
    requiresShutdown: true,
  });
  assert.equal(bothCreate.ok, true);
  if (!bothCreate.ok) return;
  assert.equal(bothCreate.data.pendingRequiresChief, true);
  assert.equal(bothCreate.data.pendingRequiresBm, true);
  const partial = await approveSchedule(ctxs.chief, bothCreate.data.id, {
    updatedAt: bothCreate.data.updatedAt,
  });
  assert.equal(partial.ok, true);
  if (partial.ok) {
    assert.equal(partial.data.status, "PENDING_APPROVAL");
    assert.ok(partial.data.pendingChiefApprovedAt);
    const bmDone = await approveSchedule(ctxs.bm, bothCreate.data.id, {
      updatedAt: partial.data.updatedAt,
    });
    assert.equal(bmDone.ok, true);
    if (bmDone.ok) assert.equal(bmDone.data.status, "ACTIVE");
  }

  const rejectCreate = await createSchedule(ctxs.sup, {
    templateId: published.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(7),
  });
  assert.equal(rejectCreate.ok, true);
  if (!rejectCreate.ok) return;
  const rejected = await rejectSchedule(ctxs.chief, rejectCreate.data.id, {
    updatedAt: rejectCreate.data.updatedAt,
    reason: "Tidak sesuai rencana",
  });
  assert.equal(rejected.ok, true);
  if (rejected.ok) assert.equal(rejected.data.status, "CANCELLED");

  // Asset guard on update/reschedule/generate.
  const guardSched = await createSchedule(ctxs.chief, {
    templateId: published.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(-1),
  });
  assert.equal(guardSched.ok, true);
  if (!guardSched.ok) return;
  await prisma.asset.update({ where: { id: asset.id }, data: { status: "OUT_OF_SERVICE" } });
  const updBlocked = await updateSchedule(ctxs.chief, guardSched.data.id, {
    priority: "HIGH",
    updatedAt: guardSched.data.updatedAt,
  });
  assert.equal(updBlocked.ok, false);
  if (!updBlocked.ok) assert.equal(updBlocked.code, "ASSET_NOT_SCHEDULABLE");
  const resBlocked = await rescheduleSchedule(ctxs.chief, guardSched.data.id, {
    nextDue: wibDate(4),
    reason: "Coba reschedule",
    updatedAt: guardSched.data.updatedAt,
  });
  assert.equal(resBlocked.ok, false);
  if (!resBlocked.ok) assert.equal(resBlocked.code, "ASSET_NOT_SCHEDULABLE");
  const genBlocked = await generateDue(ctxs.chief, {});
  assert.equal(genBlocked.ok, true);
  if (genBlocked.ok) {
    const item = genBlocked.data.items.find((row) => row.scheduleId === guardSched.data.id);
    assert.ok(!item || item.outcome === "SKIPPED");
    const woCount = await prisma.workOrder.count({ where: { pmScheduleId: guardSched.data.id } });
    assert.equal(woCount, 0);
  }
});

// ---------------------------------------------------------------------------
// Reschedule + approval + stale concurrency
// ---------------------------------------------------------------------------

test("PM-INT-003: reschedule requires reason, supervisor->chief applies, stale 409, logs original date", { skip }, async () => {
  const template = await createPublishedTemplate(ctxs.chief);
  const asset = await makeAsset();
  const created = await createSchedule(ctxs.chief, {
    templateId: template.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: wibDate(2),
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const originalDue = created.data.nextDue;

  const newDue = wibDate(12);
  const requested = await rescheduleSchedule(ctxs.sup, created.data.id, {
    nextDue: newDue,
    reason: "Menunggu sparepart",
    updatedAt: created.data.updatedAt,
  });
  assert.equal(requested.ok, true, JSON.stringify(!requested.ok ? requested : ""));
  if (!requested.ok) return;
  assert.equal(requested.data.status, "PENDING_APPROVAL");
  assert.equal(requested.data.nextDue, originalDue, "pending change not applied yet");
  assert.equal(requested.data.pendingReason, "Menunggu sparepart");
  assert.ok(requested.data.pendingChange);

  const applied = await approveSchedule(ctxs.chief, created.data.id, {
    updatedAt: requested.data.updatedAt,
  });
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.equal(applied.data.status, "ACTIVE");
  assert.equal(new Date(applied.data.nextDue).toISOString(), parsePmDate(newDue).toISOString());
  const log = applied.data.logs.find((row) => row.action === "RESCHEDULE_REQUEST");
  assert.ok(log, "reschedule request log exists");
  assert.equal(log?.reason, "Menunggu sparepart");
  assert.equal(new Date(log!.fromDate!).toISOString(), new Date(originalDue).toISOString());
  assert.equal(new Date(log!.toDate!).toISOString(), parsePmDate(newDue).toISOString());

  const stale = await rescheduleSchedule(ctxs.sup, created.data.id, {
    nextDue: wibDate(20),
    reason: "Data lama",
    updatedAt: created.data.updatedAt,
  });
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, "STALE");

  const updated = await updateSchedule(ctxs.sup, created.data.id, {
    priority: "HIGH",
    reason: "Naikkan prioritas",
    updatedAt: applied.data.updatedAt,
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.data.status, "PENDING_APPROVAL");
    assert.equal(updated.data.priority, "MEDIUM", "pending update not applied yet");
  }
});

// ---------------------------------------------------------------------------
// Generate due WO: service reuse, snapshot, idempotency, concurrency, overdue
// ---------------------------------------------------------------------------

test("PM-INT-004/005: generate due creates WO via WO service, advances nextDue, idempotent + concurrent", { skip }, async () => {
  const template = await createPublishedTemplate(ctxs.chief, { itemCount: 3 });
  const asset = await makeAsset();
  const dueDate = wibDate(-1);
  const created = await createSchedule(ctxs.chief, {
    templateId: template.id,
    assetId: asset.id,
    frequencyType: "MONTHLY",
    nextDue: dueDate,
    assignedToId: users.tech.id,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const overdueList = await listSchedules(ctxs.chief, { ...baseFilters, overdue: true });
  assert.equal(overdueList.ok, true);
  if (overdueList.ok) {
    assert.ok(overdueList.data.rows.some((row) => row.id === created.data.id));
  }

  const first = await generateDue(ctxs.chief, {});
  assert.equal(first.ok, true, JSON.stringify(!first.ok ? first : ""));
  if (!first.ok) return;
  const firstItem = first.data.items.find((row) => row.scheduleId === created.data.id);
  assert.ok(firstItem);
  assert.equal(firstItem?.outcome, "GENERATED");
  assert.ok(firstItem?.woId);

  const wo = await prisma.workOrder.findUniqueOrThrow({
    where: { id: firstItem!.woId! },
    include: { tasks: true, statusLogs: true },
  });
  assert.equal(wo.type, "PM");
  assert.equal(wo.pmScheduleId, created.data.id);
  assert.equal(new Date(wo.pmDueDate!).toISOString(), parsePmDate(dueDate).toISOString());
  assert.ok(wo.pmTemplateVersion?.includes(`v${template.version}`));
  assert.equal(wo.tasks.length, 3);
  assert.ok(wo.statusLogs.length >= 1);
  assert.equal(wo.assigneeId, users.tech.id);
  assert.equal(wo.status, "ASSIGNED");

  const afterGen = await getSchedule(ctxs.chief, created.data.id);
  assert.equal(afterGen.ok, true);
  if (afterGen.ok) {
    const expectedNext = addFrequency(parsePmDate(dueDate), "MONTHLY", null);
    assert.equal(new Date(afterGen.data.nextDue).toISOString(), expectedNext.toISOString());
    assert.ok(afterGen.data.lastGeneratedAt);
    assert.equal(afterGen.data.workOrders.length, 1);
  }

  // Idempotent second run: nextDue moved to future => no second WO.
  const second = await generateDue(ctxs.chief, {});
  assert.equal(second.ok, true);
  if (second.ok) {
    const item = second.data.items.find((row) => row.scheduleId === created.data.id);
    assert.ok(!item || item.outcome !== "GENERATED");
  }
  const countAfter = await prisma.workOrder.count({ where: { pmScheduleId: created.data.id } });
  assert.equal(countAfter, 1);

  // Concurrency: two parallel triggers on a due schedule produce exactly one WO.
  const asset2 = await makeAsset();
  const created2 = await createSchedule(ctxs.chief, {
    templateId: template.id,
    assetId: asset2.id,
    frequencyType: "CUSTOM_DAYS",
    frequencyValue: 10,
    nextDue: wibDate(-1),
  });
  assert.equal(created2.ok, true);
  if (!created2.ok) return;
  const [runA, runB] = await Promise.all([
    generateDue(ctxs.chief, { limit: 100 }),
    generateDue(ctxs.chief, { limit: 100 }),
  ]);
  assert.equal(runA.ok, true);
  assert.equal(runB.ok, true);
  const woCount2 = await prisma.workOrder.count({ where: { pmScheduleId: created2.data.id } });
  assert.equal(woCount2, 1, "unique (pmScheduleId, pmDueDate) prevents duplicate WO");

  // Completing a PM WO updates the schedule's authoritative lastCompletedAt.
  await prisma.woTask.updateMany({ where: { woId: wo.id }, data: { isDone: true } });
  await prisma.woAttachment.createMany({
    data: ["BEFORE", "AFTER"].map((kind) => ({
      woId: wo.id,
      kind: kind as "BEFORE" | "AFTER",
      data: new Uint8Array([0xff, 0xd8, 0xff, 0x00]),
      originalName: `${kind.toLowerCase()}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 8,
      uploadedById: users.tech.id,
    })),
  });
  const started = await transitionWo(ctxs.tech, wo.id, { to: "IN_PROGRESS" });
  assert.equal(started.ok, true);
  const done = await transitionWo(ctxs.tech, wo.id, { to: "DONE" });
  assert.equal(done.ok, true, JSON.stringify(!done.ok ? done : ""));
  const afterDone = await getSchedule(ctxs.chief, created.data.id);
  assert.equal(afterDone.ok, true);
  if (afterDone.ok) assert.ok(afterDone.data.lastCompletedAt);

  // History + compliance derive from authoritative WO rows.
  const history = await listMaintenanceHistory(ctxs.chief, {
    q: `WO-${String(wo.id).padStart(6, "0")}`,
    page: 1,
    pageSize: 20,
  });
  assert.equal(history.ok, true);
  if (history.ok) {
    assert.ok(history.data.rows.some((row) => row.id === wo.id));
  }
  const stats = await getPmStats(ctxs.chief);
  assert.equal(stats.ok, true);
  if (stats.ok) {
    assert.ok(stats.data.generatedWos >= 2);
    assert.ok(stats.data.eligibleDue >= 1);
    assert.ok(stats.data.complianceRate === null || typeof stats.data.complianceRate === "number");
  }
});
