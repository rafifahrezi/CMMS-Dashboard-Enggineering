import "dotenv/config";
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import { prisma } from "../../lib/prisma";
import { hashPassword } from "../../lib/auth/password";
import { buildAuthContext, sessionUserInclude } from "../../lib/auth/session";
import { login } from "../../lib/auth/login";
import {
  startMfaSetupForPendingSession,
  verifyMfaCode,
} from "../../lib/auth/account";
import { currentTotpStep, hotp } from "../../lib/auth/mfa";
import { resolveAuthContextFromToken } from "../../lib/auth/session";
import { clearRateLimitStore } from "../../lib/security/rate-limit";
import {
  hasPermission,
} from "../../lib/authorization/access-control";
import {
  ROLE_PERMISSIONS,
  ROLES,
  WO_PERMISSION_MATRIX,
  WO_PERMISSIONS,
  type RoleCode,
} from "../../lib/authorization/permissions";
import type { AuthContext } from "../../lib/types/auth";
import {
  changeStatus,
  updateAsset,
} from "../../lib/assets/service";
import {
  addAttachment,
  addTask,
  assignWo,
  createFromWr,
  createWo,
  decideApproval,
  deleteTask,
  getAttachment,
  getWo,
  listWos,
  removeAttachment,
  transitionWo,
  updateTask,
  updateWo,
  correctWo,
  woErrorResponse,
  type WoAttachmentFile,
} from "../../lib/work-orders/service";
import {
  approvalPolicy,
  requiredRoles,
  ApprovalConfigError,
} from "../../lib/work-orders/approval";
import {
  createSchema,
  type CreateWoInput,
  type WoListFilters,
} from "../../lib/work-orders/schemas";
import type { WoStatus } from "../../lib/work-orders/rules";

const dbUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "";
const isTestDb = /(?:^|[/:])engineer_pu_test(?:\?|$)/.test(dbUrl);
const skip = !isTestDb;

const PASSWORD = "KudaTerbang!2026";
const tag = `wo${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const DEFAULT_CHIEF_ABOVE = "1000000";
const DEFAULT_BM_ABOVE = "5000000";

const originalEnv = {
  WO_APPROVAL_CHIEF_ABOVE: process.env.WO_APPROVAL_CHIEF_ABOVE,
  WO_APPROVAL_BM_ABOVE: process.env.WO_APPROVAL_BM_ABOVE,
  UPLOAD_DIR: process.env.UPLOAD_DIR,
};
const uploadDir = path.join(
  process.env.TEMP ?? process.cwd(),
  "opencode",
  `wo-uploads-${tag}`,
);

type FixtureUser = { id: number; email: string; username: string };

type Fixtures = {
  buildingA: { id: number };
  buildingB: { id: number };
  floorA: { id: number };
  floorB: { id: number };
  roomA: { id: number };
  roomB: { id: number };
  category: { id: number };
  type: { id: number };
  division: { id: number };
};

let fx: Fixtures;
let roleIdByCode: Record<string, number> = {};
let passwordHash = "";
const userIds: number[] = [];
const wrIds: number[] = [];
const users: Record<
  "admin" | "chief" | "bm" | "sup" | "tech" | "tech2" | "techB" | "techInactive" | "techNoBuilding",
  FixtureUser
> = {} as never;
const ctxs: Record<
  "admin" | "chief" | "bm" | "sup" | "tech" | "tech2" | "techB" | "techNoBuilding",
  AuthContext
> = {} as never;
let assetSeq = 0;
let titleSeq = 0;

function makeAsset(
  options: {
    building?: "A" | "B";
    status?: "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED";
  } = {},
) {
  const building = options.building ?? "A";
  return prisma.asset.create({
    data: {
      assetCode: `${tag}-AST-${++assetSeq}`,
      assetName: `Asset ${tag} ${assetSeq}`,
      equipmentTypeId: fx.type.id,
      categoryId: fx.category.id,
      divisionId: fx.division.id,
      buildingId: building === "A" ? fx.buildingA.id : fx.buildingB.id,
      floorId: building === "A" ? fx.floorA.id : fx.floorB.id,
      roomId: building === "A" ? fx.roomA.id : fx.roomB.id,
      status: options.status ?? "ACTIVE",
    },
  });
}

async function makeWr(options: {
  status?: "NEW" | "APPROVED" | "CONVERTED" | "REJECTED";
  assetId?: number | null;
  building?: "A" | "B";
  description?: string;
}) {
  const building = options.building ?? "A";
  const wr = await prisma.workRequest.create({
    data: {
      requesterId: users.tech.id,
      buildingId: building === "A" ? fx.buildingA.id : fx.buildingB.id,
      floorId: building === "A" ? fx.floorA.id : fx.floorB.id,
      roomId: building === "A" ? fx.roomA.id : fx.roomB.id,
      assetId: options.assetId ?? null,
      description: options.description ?? `Permintaan ${tag} untuk perbaikan`,
      status: options.status ?? "APPROVED",
      triagedById: (options.status ?? "APPROVED") === "NEW" ? null : users.sup.id,
      triagedAt: (options.status ?? "APPROVED") === "NEW" ? null : new Date(),
      decisionNote: options.status === "REJECTED" ? "Ditolak" : null,
    },
  });
  wrIds.push(wr.id);
  return wr;
}

function approvalSummary(detail: unknown): string[] {
  const rows =
    (detail as { approvals?: { requiredRole: string; status: string }[] }).approvals ?? [];
  return rows.map((row) => `${row.requiredRole}:${row.status}`);
}

function makeCtx(role: RoleCode, userId: number, buildingIds: number[]): AuthContext {
  return {
    sessionId: 0,
    userId,
    employeeCode: `WO-${tag}-${role}`,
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

async function loadCtx(userId: number): Promise<AuthContext> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: sessionUserInclude.user.include,
  });
  const ctx = buildAuthContext(
    { id: 0, mfaVerifiedAt: new Date(), rememberMe: false },
    user,
  );
  assert.ok(ctx, `context for user ${userId}`);
  return ctx;
}

async function createUser(
  suffix: string,
  role: RoleCode,
  buildingIds: number[],
  isActive = true,
): Promise<FixtureUser> {
  const user = await prisma.user.create({
    data: {
      employeeCode: `WO-${tag}-${String(suffix)}`.toUpperCase(),
      name: `WO ${String(suffix)} ${tag}`,
      email: `${tag}.${String(suffix).toLowerCase()}@example.test`,
      username: `${tag}.${String(suffix).toLowerCase()}`,
      roleId: roleIdByCode[role]!,
      isActive,
      credential: { create: { passwordHash } },
      ...(buildingIds.length
        ? {
            buildings: {
              create: buildingIds.map((buildingId) => ({ buildingId })),
            },
          }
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
    ipAddress: "198.51.100.30",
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
  const step = currentTotpStep();
  const verified = await verifyMfaCode({
    token: result.token,
    code: hotp(setup.secret, step),
  });
  assert.equal(verified.ok, true);
  if (!verified.ok) throw new Error("MFA verify failed");
  const ctx = await resolveAuthContextFromToken(result.token);
  assert.ok(ctx, "MFA login context");
  return ctx;
}

async function createWoOk(
  actor: AuthContext,
  assetId: number,
  overrides: Partial<CreateWoInput> = {},
) {
  const input: CreateWoInput = {
    type: "CM",
    assetId,
    title: `WO ${tag} ${++titleSeq}`,
    priority: "MEDIUM",
    ...overrides,
  };
  const result = await createWo(actor, input);
  assert.equal(result.ok, true, `createWo failed: ${JSON.stringify(!result.ok ? result : "")}`);
  if (!result.ok) throw new Error("createWo failed");
  return result.data;
}

async function transitionOk(
  actor: AuthContext,
  id: number,
  to: WoStatus,
  extra: { reason?: string; completionNote?: string } = {},
) {
  const result = await transitionWo(actor, id, { to, ...extra });
  assert.equal(result.ok, true, `transition ${to} failed: ${JSON.stringify(!result.ok ? result : "")}`);
  if (!result.ok) throw new Error("transition failed");
  return result.data;
}

function jpeg(): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
}

function png(): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
}

function webp(): Buffer {
  const buffer = Buffer.alloc(16);
  buffer.write("RIFF", 0, "ascii");
  buffer.write("WEBP", 8, "ascii");
  return buffer;
}

function photo(
  kind: "BEFORE" | "AFTER" | "OTHER",
  buffer: Buffer = jpeg(),
  originalName = "foto.jpg",
): WoAttachmentFile {
  return { buffer, originalName, kind };
}

const defaultFilters: WoListFilters = {
  sort: "createdAt",
  order: "desc",
  page: 1,
  pageSize: 100,
};

async function scanForLegacyWorkOrderString(dir: string): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await scanForLegacyWorkOrderString(full)));
    } else if (/\.(ts|tsx|js|jsx|css)$/.test(entry.name)) {
      const content = await readFile(full, "utf8");
      if (content.includes("work_order.")) found.push(full);
    }
  }
  return found;
}

before(async () => {
  if (!isTestDb) return;
  process.env.WO_APPROVAL_CHIEF_ABOVE = DEFAULT_CHIEF_ABOVE;
  process.env.WO_APPROVAL_BM_ABOVE = DEFAULT_BM_ABOVE;
  process.env.UPLOAD_DIR = uploadDir;

  const roles = await prisma.role.findMany({ select: { id: true, code: true } });
  roleIdByCode = Object.fromEntries(roles.map((r) => [r.code, r.id]));
  for (const code of ROLES) {
    assert.ok(roleIdByCode[code], `missing role ${code}; run seed first`);
  }
  passwordHash = await hashPassword(PASSWORD);

  const buildingA = await prisma.building.create({
    data: { buildingCode: `${tag}-BA`, buildingName: `Building A ${tag}` },
  });
  const buildingB = await prisma.building.create({
    data: { buildingCode: `${tag}-BB`, buildingName: `Building B ${tag}` },
  });
  const floorA = await prisma.floor.create({
    data: { buildingId: buildingA.id, floorCode: `${tag}-FA`, floorName: `Floor A ${tag}` },
  });
  const floorB = await prisma.floor.create({
    data: { buildingId: buildingB.id, floorCode: `${tag}-FB`, floorName: `Floor B ${tag}` },
  });
  const roomA = await prisma.room.create({
    data: { floorId: floorA.id, roomCode: `${tag}-RA`, roomName: `Room A ${tag}` },
  });
  const roomB = await prisma.room.create({
    data: { floorId: floorB.id, roomCode: `${tag}-RB`, roomName: `Room B ${tag}` },
  });
  const category = await prisma.assetCategory.create({
    data: { categoryCode: `${tag}-CAT`, categoryName: `Category ${tag}` },
  });
  const type = await prisma.equipmentType.create({
    data: {
      equipmentTypeCode: `${tag}-TYP`,
      equipmentTypeName: `Type ${tag}`,
      equipmentFamily: "TEST_FAMILY",
    },
  });
  const division = await prisma.division.create({
    data: { divisionCode: `${tag}-DIV`, divisionName: `Division ${tag}` },
  });
  fx = { buildingA, buildingB, floorA, floorB, roomA, roomB, category, type, division };

  users.admin = await createUser("admin", "ADMIN", []);
  users.chief = await createUser("chief", "CHIEF", []);
  users.bm = await createUser("bm", "BUILDING_MANAGER", [buildingA.id]);
  users.sup = await createUser("sup", "SUPERVISOR", [buildingA.id]);
  users.tech = await createUser("tech", "TECHNICIAN", [buildingA.id]);
  users.tech2 = await createUser("tech2", "TECHNICIAN", [buildingA.id]);
  users.techB = await createUser("techb", "TECHNICIAN", [buildingB.id]);
  users.techInactive = await createUser("techinactive", "TECHNICIAN", [buildingA.id], false);
  users.techNoBuilding = await createUser("technobuilding", "TECHNICIAN", []);

  for (const key of [
    "admin",
    "chief",
    "bm",
    "sup",
    "tech",
    "tech2",
    "techB",
    "techNoBuilding",
  ] as const) {
    ctxs[key] = await loadCtx(users[key].id);
  }
});

beforeEach(() => {
  if (!isTestDb) return;
  process.env.WO_APPROVAL_CHIEF_ABOVE = DEFAULT_CHIEF_ABOVE;
  process.env.WO_APPROVAL_BM_ABOVE = DEFAULT_BM_ABOVE;
  process.env.UPLOAD_DIR = uploadDir;
  clearRateLimitStore();
});

after(async () => {
  if (!isTestDb || !fx) return;
  try {
    const wos = await prisma.workOrder.findMany({
      where: { createdById: { in: userIds } },
      select: { id: true },
    });
    const woIds = wos.map((row) => row.id);
    if (woIds.length > 0) {
      await prisma.workRequest.updateMany({
        where: { convertedWoId: { in: woIds } },
        data: { status: "APPROVED", convertedWoId: null, convertedAt: null, convertedById: null },
      });
      await prisma.woApproval.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.woStatusLog.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.woTask.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.woAttachment.deleteMany({ where: { woId: { in: woIds } } });
      await prisma.workOrder.deleteMany({ where: { id: { in: woIds } } });
    }
    const wrs = await prisma.workRequest.findMany({
      where: { OR: [{ requesterId: { in: userIds } }, ...(wrIds.length ? [{ id: { in: wrIds } }] : [])] },
      select: { id: true },
    });
    if (wrs.length > 0) {
      const ids = wrs.map((row) => row.id);
      await prisma.wrAttachment.deleteMany({ where: { wrId: { in: ids } } });
      await prisma.workRequest.deleteMany({ where: { id: { in: ids } } });
    }
    const assets = await prisma.asset.findMany({
      where: { assetCode: { startsWith: tag } },
      select: { id: true },
    });
    const assetIds = assets.map((row) => String(row.id));
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { actorUserId: { in: userIds } },
          ...(woIds.length
            ? [{ entityType: "work_orders", entityId: { in: woIds.map(String) } }]
            : []),
          ...(wrIds.length
            ? [{ entityType: "work_requests", entityId: { in: wrIds.map(String) } }]
            : []),
          ...(assetIds.length
            ? [{ entityType: "assets", entityId: { in: assetIds } }]
            : []),
        ],
      },
    });
    await prisma.securityEvent.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.loginAttempt.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.asset.deleteMany({ where: { assetCode: { startsWith: tag } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.room.deleteMany({ where: { roomCode: { startsWith: tag } } });
    await prisma.floor.deleteMany({ where: { floorCode: { startsWith: tag } } });
    await prisma.building.deleteMany({ where: { buildingCode: { startsWith: tag } } });
    await prisma.assetCategory.deleteMany({ where: { categoryCode: { startsWith: tag } } });
    await prisma.equipmentType.deleteMany({ where: { equipmentTypeCode: { startsWith: tag } } });
    await prisma.division.deleteMany({ where: { divisionCode: { startsWith: tag } } });
  } finally {
    await rm(uploadDir, { recursive: true, force: true }).catch(() => undefined);
    process.env.WO_APPROVAL_CHIEF_ABOVE = originalEnv.WO_APPROVAL_CHIEF_ABOVE;
    process.env.WO_APPROVAL_BM_ABOVE = originalEnv.WO_APPROVAL_BM_ABOVE;
    process.env.UPLOAD_DIR = originalEnv.UPLOAD_DIR;
    await prisma.$disconnect();
  }
});

// ---------------------------------------------------------------------------
// Permissions and scope
// ---------------------------------------------------------------------------

test("WO-01/02/03/04: real login RBAC matrix from DB; no legacy app strings", { skip }, async () => {
  const dbPermissions = await prisma.permission.findMany({
    where: { code: { in: [...WO_PERMISSIONS] } },
    select: { code: true },
  });
  assert.equal(dbPermissions.length, WO_PERMISSIONS.length, "all 13 wo:* codes exist in DB");

  const roleForUser: Record<keyof typeof ctxs, RoleCode> = {
    admin: "ADMIN",
    chief: "CHIEF",
    bm: "BUILDING_MANAGER",
    sup: "SUPERVISOR",
    tech: "TECHNICIAN",
    tech2: "TECHNICIAN",
    techB: "TECHNICIAN",
    techNoBuilding: "TECHNICIAN",
  };
  const loginKeys = ["admin", "chief", "bm", "sup", "tech"] as const;
  for (const key of loginKeys) {
    const role = roleForUser[key];
    const ctx = await loginCtx(users[key]);
    assert.equal(ctx.role, role);
    const woPerms = ctx.permissions.filter((code) => code.startsWith("wo:")).sort();
    const expected = [...WO_PERMISSION_MATRIX[role]].sort();
    assert.deepEqual(woPerms, expected, `${role} login ctx wo:* matrix`);
    for (const code of WO_PERMISSIONS) {
      assert.equal(
        hasPermission(ctx, code),
        expected.includes(code),
        `${role} hasPermission ${code}`,
      );
    }
    assert.equal(hasPermission(ctx, "wo:unknown"), false);
    assert.equal(hasPermission(ctx, "wo:*"), false);

    const dbRolePerms = await prisma.rolePermission.findMany({
      where: { roleId: roleIdByCode[role]! },
      include: { permission: { select: { code: true } } },
    });
    const dbWo = dbRolePerms
      .map((row) => row.permission.code)
      .filter((code) => code.startsWith("wo:"))
      .sort();
    assert.deepEqual(dbWo, expected, `${role} DB role_permissions matrix`);
  }

  // Missing wo:* in ctx => deny (no fallback / no wildcard).
  for (const role of ROLES) {
    const ctx = makeCtx(role, 1, []);
    const stripped = {
      ...ctx,
      permissions: ctx.permissions.filter((code) => !code.startsWith("wo:")),
    };
    for (const code of WO_PERMISSIONS) {
      assert.equal(hasPermission(stripped, code), false, `${role} no fallback ${code}`);
    }
  }

  const legacyFiles = [
    ...(await scanForLegacyWorkOrderString(path.join(process.cwd(), "app"))),
    ...(await scanForLegacyWorkOrderString(path.join(process.cwd(), "lib"))),
  ];
  assert.deepEqual(legacyFiles, [], "no work_order. string in app/ and lib/");

  const migrationSql = await readFile(
    "prisma/migrations/20261226000100_wo_permissions/migration.sql",
    "utf8",
  );
  assert.ok(!/DELETE\s+FROM\s+"?permissions/i.test(migrationSql));
  assert.ok(!/TRUNCATE/i.test(migrationSql));
});

test("WO-06/08/09: scope hides out-of-scope WO as 404; BM read-only", { skip }, async () => {
  const assetA = await makeAsset();
  const assetB = await makeAsset({ building: "B" });
  const woA = await createWoOk(ctxs.sup, assetA.id);
  const woB = await createWoOk(ctxs.chief, assetB.id);

  // Supervisor A: B detail + mutations -> 404.
  const detailB = await getWo(ctxs.sup, woB.id);
  assert.equal(detailB.ok, false);
  if (!detailB.ok) assert.equal(detailB.code, "NOT_FOUND");
  const transB = await transitionWo(ctxs.sup, woB.id, {
    to: "CANCELLED",
    reason: "Tidak boleh lintas gedung",
  });
  assert.equal(transB.ok, false);
  if (!transB.ok) assert.equal(transB.code, "NOT_FOUND");
  const assignB = await assignWo(ctxs.sup, woB.id, { assigneeId: users.tech.id });
  assert.equal(assignB.ok, false);
  if (!assignB.ok) assert.equal(assignB.code, "NOT_FOUND");
  const taskB = await addTask(ctxs.sup, woB.id, { description: "Tugas lintas gedung" });
  assert.equal(taskB.ok, false);
  if (!taskB.ok) assert.equal(taskB.code, "NOT_FOUND");
  const attachB = await addAttachment(ctxs.sup, woB.id, photo("OTHER"));
  assert.equal(attachB.ok, false);
  if (!attachB.ok) assert.equal(attachB.code, "NOT_FOUND");

  // BM A: WO B approval -> 404; WO A transition/assign/update -> 403.
  const woBApproval = await createWoOk(ctxs.chief, assetB.id, { requiresShutdown: true });
  const bmApproveB = await decideApproval(ctxs.bm, woBApproval.id, "BUILDING_MANAGER", {
    decision: "APPROVED",
  });
  assert.equal(bmApproveB.ok, false);
  if (!bmApproveB.ok) assert.equal(bmApproveB.code, "NOT_FOUND");

  const bmList = await listWos(ctxs.bm, { ...defaultFilters, q: tag });
  assert.equal(bmList.ok, true);
  if (bmList.ok) {
    assert.ok(bmList.data.rows.some((row) => row.id === woA.id));
    assert.ok(!bmList.data.rows.some((row) => row.id === woB.id));
  }
  const bmDetail = await getWo(ctxs.bm, woA.id);
  assert.equal(bmDetail.ok, true);
  if (bmDetail.ok) {
    assert.equal(bmDetail.data.buildingId, fx.buildingA.id);
    assert.equal("estimatedCost" in bmDetail.data, true);
  }
  const bmTransition = await transitionWo(ctxs.bm, woA.id, {
    to: "CANCELLED",
    reason: "BM tidak boleh transisi",
  });
  assert.equal(bmTransition.ok, false);
  if (!bmTransition.ok) assert.equal(bmTransition.code, "FORBIDDEN");
  const bmAssign = await assignWo(ctxs.bm, woA.id, { assigneeId: users.tech.id });
  assert.equal(bmAssign.ok, false);
  if (!bmAssign.ok) assert.equal(bmAssign.code, "FORBIDDEN");
  const bmUpdate = await updateWo(ctxs.bm, woA.id, {
    title: "BM edit",
    updatedAt: woA.updatedAt,
  });
  assert.equal(bmUpdate.ok, false);
  if (!bmUpdate.ok) assert.equal(bmUpdate.code, "FORBIDDEN");

  // Chief and Admin see both buildings; Admin cannot transition.
  for (const actor of [ctxs.chief, ctxs.admin]) {
    const list = await listWos(actor, { ...defaultFilters, q: tag });
    assert.equal(list.ok, true);
    if (list.ok) {
      assert.ok(list.data.rows.some((row) => row.id === woA.id));
      assert.ok(list.data.rows.some((row) => row.id === woB.id));
    }
    const detail = await getWo(actor, woB.id);
    assert.equal(detail.ok, true);
  }
  const adminTransition = await transitionWo(ctxs.admin, woA.id, {
    to: "CANCELLED",
    reason: "Admin tidak boleh transisi",
  });
  assert.equal(adminTransition.ok, false);
  if (!adminTransition.ok) assert.equal(adminTransition.code, "FORBIDDEN");
});

test("WO-07: technician list/own detail; reassign revokes access; no cost/approvals", { skip }, async () => {
  const asset = await makeAsset();
  const created = await createWoOk(ctxs.sup, asset.id, {
    assigneeId: users.tech.id,
    estimatedCost: "2500000.00",
  });

  const list = await listWos(ctxs.tech, { ...defaultFilters, q: tag });
  assert.equal(list.ok, true);
  if (list.ok) {
    assert.ok(list.data.rows.some((row) => row.id === created.id));
    for (const row of list.data.rows) {
      assert.equal(row.assigneeId, users.tech.id);
      assert.equal("estimatedCost" in row, false);
      assert.equal("actualCost" in row, false);
    }
  }
  const own = await getWo(ctxs.tech, created.id);
  assert.equal(own.ok, true);
  if (own.ok) {
    assert.equal("estimatedCost" in own.data, false);
    assert.equal("actualCost" in own.data, false);
    assert.equal("approvals" in own.data, false);
    assert.ok(!JSON.stringify(own.data).includes("storageKey"));
  }

  const reassigned = await assignWo(ctxs.sup, created.id, { assigneeId: users.tech2.id });
  assert.equal(reassigned.ok, true);
  const lost = await getWo(ctxs.tech, created.id);
  assert.equal(lost.ok, false);
  if (!lost.ok) assert.equal(lost.code, "NOT_FOUND");
  const gained = await getWo(ctxs.tech2, created.id);
  assert.equal(gained.ok, true);
});

test("WO-10/11/13: create validation, selectable assets, building snapshot, costs", { skip }, async () => {
  const assetActive = await makeAsset();
  const assetOos = await makeAsset({ status: "OUT_OF_SERVICE" });
  const assetRetired = await makeAsset({ status: "RETIRED" });
  const assetB = await makeAsset({ building: "B" });

  const badBuilding = createSchema.safeParse({
    type: "CM",
    assetId: assetActive.id,
    title: "Dengan building",
    priority: "MEDIUM",
    buildingId: fx.buildingA.id,
  });
  assert.equal(badBuilding.success, false, "buildingId body rejected");

  const retired = await createWo(ctxs.sup, {
    type: "CM",
    assetId: assetRetired.id,
    title: "Aset retired",
    priority: "MEDIUM",
  });
  assert.equal(retired.ok, false);
  if (!retired.ok) assert.equal(retired.code, "ASSET_NOT_SELECTABLE");

  const oosPm = await createWo(ctxs.sup, {
    type: "PM",
    assetId: assetOos.id,
    title: "PM aset OOS",
    priority: "MEDIUM",
  });
  assert.equal(oosPm.ok, false);
  if (!oosPm.ok) assert.equal(oosPm.code, "ASSET_NOT_SELECTABLE");

  const oosCm = await createWoOk(ctxs.sup, assetOos.id, { type: "CM" });
  assert.equal(oosCm.buildingId, fx.buildingA.id);

  const outsideScope = await createWo(ctxs.sup, {
    type: "CM",
    assetId: assetB.id,
    title: "Aset luar scope",
    priority: "MEDIUM",
  });
  assert.equal(outsideScope.ok, false);
  if (!outsideScope.ok) assert.equal(outsideScope.code, "ASSET_NOT_SELECTABLE");

  const created = await createWoOk(ctxs.sup, assetActive.id, {
    estimatedCost: "1250000.50",
  });
  assert.equal(created.buildingId, assetActive.buildingId);
  assert.equal(created.assetId, assetActive.id);

  // Negative/float costs rejected by schema and DB check.
  assert.equal(
    createSchema.safeParse({
      type: "CM",
      assetId: assetActive.id,
      title: "Negatif",
      priority: "MEDIUM",
      estimatedCost: "-1",
    }).success,
    false,
  );
  assert.equal(
    createSchema.safeParse({
      type: "CM",
      assetId: assetActive.id,
      title: "Float",
      priority: "MEDIUM",
      estimatedCost: 1000.5,
    }).success,
    false,
  );
  await assert.rejects(() =>
    prisma.$executeRaw`UPDATE "work_orders" SET "estimated_cost" = -1 WHERE "id" = ${created.id}`,
  );
});

// ---------------------------------------------------------------------------
// Assignment, workflow, tasks
// ---------------------------------------------------------------------------

test("WO-12: WR conversion atomic, links, conflicts, asset fill", { skip }, async () => {
  const asset = await makeAsset();
  const wr = await makeWr({ status: "APPROVED", assetId: asset.id });
  const converted = await createFromWr(ctxs.sup, wr.id, {});
  assert.equal(converted.ok, true);
  if (!converted.ok) return;
  assert.equal(converted.data.status, "OPEN");
  assert.equal(converted.data.wrId, wr.id);
  assert.equal(converted.data.assetId, asset.id);
  const wrAfter = await prisma.workRequest.findUniqueOrThrow({ where: { id: wr.id } });
  assert.equal(wrAfter.status, "CONVERTED");
  assert.equal(wrAfter.convertedWoId, converted.data.id);

  const wrNew = await makeWr({ status: "NEW", assetId: asset.id });
  const notApproved = await createFromWr(ctxs.sup, wrNew.id, {});
  assert.equal(notApproved.ok, false);
  if (!notApproved.ok) assert.equal(notApproved.code, "INVALID_TRANSITION");

  const wrNoAsset = await makeWr({ status: "APPROVED", assetId: null });
  const missingAsset = await createFromWr(ctxs.sup, wrNoAsset.id, {});
  assert.equal(missingAsset.ok, false);
  if (!missingAsset.ok) assert.equal(missingAsset.code, "ASSET_REQUIRED");
  const withAsset = await createFromWr(ctxs.sup, wrNoAsset.id, { assetId: asset.id });
  assert.equal(withAsset.ok, true);
  if (withAsset.ok) {
    const filled = await prisma.workRequest.findUniqueOrThrow({ where: { id: wrNoAsset.id } });
    assert.equal(filled.assetId, asset.id);
    assert.equal(filled.status, "CONVERTED");
    assert.equal(filled.convertedWoId, withAsset.data.id);
  }

  const assetB = await makeAsset({ building: "B" });
  const wrMismatch = await makeWr({ status: "APPROVED", assetId: null, building: "A" });
  const mismatch = await createFromWr(ctxs.chief, wrMismatch.id, { assetId: assetB.id });
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.code, "ASSET_BUILDING_MISMATCH");
  const stillApproved = await prisma.workRequest.findUniqueOrThrow({ where: { id: wrMismatch.id } });
  assert.equal(stillApproved.status, "APPROVED");

  // Failure inside transaction (invalid assignee) leaves WR APPROVED.
  const wrFail = await makeWr({ status: "APPROVED", assetId: asset.id });
  const failed = await createFromWr(ctxs.sup, wrFail.id, { assigneeId: users.sup.id });
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.equal(failed.code, "INVALID_ASSIGNEE");
  const wrFailAfter = await prisma.workRequest.findUniqueOrThrow({ where: { id: wrFail.id } });
  assert.equal(wrFailAfter.status, "APPROVED");
  assert.equal(wrFailAfter.convertedWoId, null);

  // Concurrent conversion: exactly one succeeds.
  const wrRace = await makeWr({ status: "APPROVED", assetId: asset.id });
  const [first, second] = await Promise.all([
    createFromWr(ctxs.sup, wrRace.id, {}),
    createFromWr(ctxs.sup, wrRace.id, {}),
  ]);
  const successes = [first, second].filter((r) => r.ok);
  const failures = [first, second].filter((r) => !r.ok);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  if (failures[0] && !failures[0].ok) {
    assert.ok(["WR_ALREADY_CONVERTED", "STALE", "INVALID_TRANSITION"].includes(failures[0].code));
  }
  const linkedCount = await prisma.workOrder.count({ where: { wrId: wrRace.id } });
  assert.equal(linkedCount, 1);
});

test("WO-14: invalid assignee rejected; reassign IN_PROGRESS keeps status", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id);

  for (const invalidId of [users.sup.id, users.techInactive.id, users.techNoBuilding.id]) {
    const result = await assignWo(ctxs.sup, wo.id, { assigneeId: invalidId });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "INVALID_ASSIGNEE");
  }
  const assigned = await assignWo(ctxs.sup, wo.id, { assigneeId: users.tech.id });
  assert.equal(assigned.ok, true);
  if (assigned.ok) assert.equal(assigned.data.status, "ASSIGNED");

  await transitionOk(ctxs.tech, wo.id, "IN_PROGRESS");
  const reassigned = await assignWo(ctxs.sup, wo.id, { assigneeId: users.tech2.id });
  assert.equal(reassigned.ok, true);
  if (reassigned.ok) {
    assert.equal(reassigned.data.status, "IN_PROGRESS");
    assert.equal(reassigned.data.assigneeId, users.tech2.id);
  }
});

test("WO-15: full OPEN to CLOSED path writes ordered status logs", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
  });
  assert.equal(wo.status, "ASSIGNED");
  await transitionOk(ctxs.tech, wo.id, "IN_PROGRESS");
  const startedRes = await getWo(ctxs.sup, wo.id);
  assert.equal(startedRes.ok, true);
  const startedAt = startedRes.ok ? startedRes.data.startedAt : null;
  await transitionOk(ctxs.tech, wo.id, "WAITING_PART", { reason: "Menunggu suku cadang" });
  await transitionOk(ctxs.sup, wo.id, "IN_PROGRESS");
  await transitionOk(ctxs.tech, wo.id, "DONE");
  await transitionOk(ctxs.sup, wo.id, "VERIFIED");
  const closed = await transitionOk(ctxs.sup, wo.id, "CLOSED");
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.startedAt, startedAt);

  const logs = await prisma.woStatusLog.findMany({
    where: { woId: wo.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const pairs = logs.map((log) => `${log.fromStatus ?? "null"}->${log.toStatus}`);
  assert.deepEqual(pairs, [
    "null->OPEN",
    "OPEN->ASSIGNED",
    "ASSIGNED->IN_PROGRESS",
    "IN_PROGRESS->WAITING_PART",
    "WAITING_PART->IN_PROGRESS",
    "IN_PROGRESS->DONE",
    "DONE->VERIFIED",
    "VERIFIED->CLOSED",
  ]);
  assert.equal(logs[2]!.actorId, users.tech.id);
  assert.equal(logs[4]!.actorId, users.sup.id);
  assert.ok(logs.every((log) => log.createdAt instanceof Date));
});

test("WO-16: invalid transitions 409; locked terminal 409; concurrent transition STALE", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id, { assigneeId: users.tech.id });
  const invalid = await transitionWo(ctxs.tech, wo.id, { to: "OPEN" });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.code, "INVALID_TRANSITION");

  const openWo = await createWoOk(ctxs.sup, asset.id);
  const cancelled = await transitionOk(ctxs.sup, openWo.id, "CANCELLED", {
    reason: "Tidak jadi dikerjakan",
  });
  const locked = await transitionWo(ctxs.sup, cancelled.id, {
    to: "ASSIGNED",
  });
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.code, "LOCKED");

  const race = await createWoOk(ctxs.sup, asset.id, { assigneeId: users.tech.id });
  const [a, b] = await Promise.all([
    transitionWo(ctxs.tech, race.id, { to: "IN_PROGRESS" }),
    transitionWo(ctxs.tech, race.id, { to: "IN_PROGRESS" }),
  ]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  const failed = [a, b].find((r) => !r.ok);
  assert.ok(failed && !failed.ok);
  if (failed && !failed.ok) {
    assert.ok(["STALE", "INVALID_TRANSITION"].includes(failed.code));
  }
  const raceRow = await prisma.workOrder.findUniqueOrThrow({ where: { id: race.id } });
  assert.equal(raceRow.status, "IN_PROGRESS");
});

test("WO-17: submit guards list missing task/photo/note; INSPECTION needs no photos", { skip }, async () => {
  const asset = await makeAsset();
  const cm = await createWoOk(ctxs.sup, asset.id, {
    type: "CM",
    assigneeId: users.tech.id,
    tasks: [{ description: "Ganti bearing", isRequired: true }],
  });
  await transitionOk(ctxs.tech, cm.id, "IN_PROGRESS");
  await addAttachment(ctxs.tech, cm.id, photo("BEFORE"));
  const missing = await transitionWo(ctxs.tech, cm.id, { to: "DONE" });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "REQUIREMENTS_INCOMPLETE");
    const list = (missing.details?.missing ?? []) as string[];
    assert.ok(list.includes("task:1"));
    assert.ok(list.includes("photo:AFTER"));
    assert.ok(list.includes("completionNote"));
  }

  const taskId = cm.tasks[0]!.id;
  const doneTask = await updateTask(ctxs.tech, cm.id, taskId, { isDone: true });
  assert.equal(doneTask.ok, true);
  await addAttachment(ctxs.tech, cm.id, photo("AFTER"));
  const done = await transitionOk(ctxs.tech, cm.id, "DONE", {
    completionNote: "Bearing sudah diganti dan diuji",
  });
  assert.equal(done.status, "DONE");

  const inspection = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
  });
  await transitionOk(ctxs.tech, inspection.id, "IN_PROGRESS");
  const inspectionDone = await transitionOk(ctxs.tech, inspection.id, "DONE");
  assert.equal(inspectionDone.status, "DONE");
});

test("WO-18: assignee cannot verify; rework requires reason, increments rework_count", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
  });
  await transitionOk(ctxs.tech, wo.id, "IN_PROGRESS");
  const startedAt = (await getWo(ctxs.sup, wo.id));
  assert.equal(startedAt.ok, true);
  const originalStartedAt = startedAt.ok ? startedAt.data.startedAt : null;
  await transitionOk(ctxs.tech, wo.id, "DONE");

  const selfVerify = await transitionWo(ctxs.tech, wo.id, { to: "VERIFIED" });
  assert.equal(selfVerify.ok, false);
  if (!selfVerify.ok) assert.equal(selfVerify.code, "FORBIDDEN");

  const reworkNoReason = await transitionWo(ctxs.sup, wo.id, { to: "IN_PROGRESS" });
  assert.equal(reworkNoReason.ok, false);
  if (!reworkNoReason.ok) {
    assert.equal(reworkNoReason.code, "REQUIREMENTS_INCOMPLETE");
  }
  const rework = await transitionOk(ctxs.sup, wo.id, "IN_PROGRESS", {
    reason: "Hasil belum sesuai",
  });
  assert.equal(rework.status, "IN_PROGRESS");
  assert.equal(rework.reworkCount, 1);
  assert.equal(rework.startedAt, originalStartedAt);
});

test("WO-19/23: close permission and approvals; emergency start still blocked on close", { skip }, async () => {
  const asset = await makeAsset();
  const normal = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
  });
  await transitionOk(ctxs.tech, normal.id, "IN_PROGRESS");
  await transitionOk(ctxs.tech, normal.id, "DONE");
  await transitionOk(ctxs.sup, normal.id, "VERIFIED");
  const normalClosed = await transitionOk(ctxs.sup, normal.id, "CLOSED");
  assert.equal(normalClosed.status, "CLOSED");

  const gated = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
    requiresShutdown: true,
  });
  const blockedStart = await transitionWo(ctxs.tech, gated.id, { to: "IN_PROGRESS" });
  assert.equal(blockedStart.ok, false);
  if (!blockedStart.ok) {
    assert.equal(blockedStart.code, "APPROVAL_REQUIRED");
    const missing = (blockedStart.details?.missing ?? []) as string[];
    assert.ok(missing.includes("BUILDING_MANAGER"));
  }

  const emergency = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
    requiresShutdown: true,
    isEmergency: true,
  });
  await transitionOk(ctxs.tech, emergency.id, "IN_PROGRESS");
  await transitionOk(ctxs.tech, emergency.id, "DONE");
  await transitionOk(ctxs.sup, emergency.id, "VERIFIED");

  const supClose = await transitionWo(ctxs.sup, emergency.id, { to: "CLOSED" });
  assert.equal(supClose.ok, false);
  if (!supClose.ok) assert.equal(supClose.code, "FORBIDDEN");

  const chiefClosePending = await transitionWo(ctxs.chief, emergency.id, { to: "CLOSED" });
  assert.equal(chiefClosePending.ok, false);
  if (!chiefClosePending.ok) {
    assert.equal(chiefClosePending.code, "APPROVAL_REQUIRED");
  }

  const approved = await decideApproval(ctxs.bm, emergency.id, "BUILDING_MANAGER", {
    decision: "APPROVED",
  });
  assert.equal(approved.ok, true);
  const chiefClosed = await transitionOk(ctxs.chief, emergency.id, "CLOSED");
  assert.equal(chiefClosed.status, "CLOSED");
});

test("WO-20: CLOSED PATCH locked; correction permission/reason/audit", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
  });
  await transitionOk(ctxs.tech, wo.id, "IN_PROGRESS");
  await transitionOk(ctxs.tech, wo.id, "DONE");
  await transitionOk(ctxs.sup, wo.id, "VERIFIED");
  const closed = await transitionOk(ctxs.sup, wo.id, "CLOSED");

  const patched = await updateWo(ctxs.sup, closed.id, {
    title: "Edit setelah closed",
    updatedAt: closed.updatedAt,
  });
  assert.equal(patched.ok, false);
  if (!patched.ok) assert.equal(patched.code, "LOCKED");

  const supCorrect = await correctWo(ctxs.sup, closed.id, {
    title: "Koreksi",
    correctionReason: "Perbaikan data",
  });
  assert.equal(supCorrect.ok, false);
  if (!supCorrect.ok) assert.equal(supCorrect.code, "FORBIDDEN");

  const noReason = await correctWo(ctxs.chief, closed.id, {
    title: "Koreksi",
    correctionReason: "abc",
  });
  assert.equal(noReason.ok, false);
  if (!noReason.ok) assert.equal(noReason.code, "INVALID_INPUT");

  const corrected = await correctWo(ctxs.chief, closed.id, {
    title: "Judul dikoreksi",
    correctionReason: "Perbaikan data setelah closed",
  });
  assert.equal(corrected.ok, true);
  if (corrected.ok) {
    assert.equal(corrected.data.status, "CLOSED");
    assert.equal(corrected.data.title, "Judul dikoreksi");
  }
  assert.ok(
    await prisma.auditLog.findFirst({
      where: {
        action: "WO_CORRECT",
        entityType: "work_orders",
        entityId: String(closed.id),
      },
    }),
  );
  const adminCorrect = await correctWo(ctxs.admin, closed.id, {
    title: "Koreksi admin",
    correctionReason: "Perbaikan oleh admin",
  });
  assert.equal(adminCorrect.ok, true);
});

test("WO-21: cancel OPEN supervisor allowed; IN_PROGRESS only Chief; reason required", { skip }, async () => {
  const asset = await makeAsset();
  const open = await createWoOk(ctxs.sup, asset.id);
  const noReason = await transitionWo(ctxs.sup, open.id, { to: "CANCELLED" });
  assert.equal(noReason.ok, false);
  if (!noReason.ok) {
    assert.equal(noReason.code, "REQUIREMENTS_INCOMPLETE");
  }
  const cancelled = await transitionOk(ctxs.sup, open.id, "CANCELLED", {
    reason: "Dibatalkan oleh perencana",
  });
  assert.equal(cancelled.status, "CANCELLED");

  const inProgress = await createWoOk(ctxs.sup, asset.id, { assigneeId: users.tech.id });
  await transitionOk(ctxs.tech, inProgress.id, "IN_PROGRESS");
  const supCancel = await transitionWo(ctxs.sup, inProgress.id, {
    to: "CANCELLED",
    reason: "Supervisor tidak berwenang",
  });
  assert.equal(supCancel.ok, false);
  if (!supCancel.ok) assert.equal(supCancel.code, "FORBIDDEN");
  const chiefCancel = await transitionOk(ctxs.chief, inProgress.id, "CANCELLED", {
    reason: "Dibatalkan oleh chief",
  });
  assert.equal(chiefCancel.status, "CANCELLED");
});

test("WO-27: task check by assignee, status window, other technician 404, seq renumber", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id, {
    type: "INSPECTION",
    assigneeId: users.tech.id,
    tasks: [
      { description: "Tugas satu", isRequired: false },
      { description: "Tugas dua", isRequired: false },
    ],
  });
  await transitionOk(ctxs.tech, wo.id, "IN_PROGRESS");
  const firstTask = wo.tasks[0]!;
  const checked = await updateTask(ctxs.tech, wo.id, firstTask.id, {
    isDone: true,
    note: "Selesai",
  });
  assert.equal(checked.ok, true);

  const otherTech = await updateTask(ctxs.tech2, wo.id, firstTask.id, { isDone: true });
  assert.equal(otherTech.ok, false);
  if (!otherTech.ok) assert.equal(otherTech.code, "NOT_FOUND");

  const deleted = await deleteTask(ctxs.sup, wo.id, firstTask.id);
  assert.equal(deleted.ok, true);
  if (deleted.ok) {
    assert.equal(deleted.data.tasks.length, 1);
    assert.equal(deleted.data.tasks[0]!.seq, 1);
  }
  const added = await addTask(ctxs.sup, wo.id, {
    description: "Tugas tiga",
    isRequired: false,
  });
  assert.equal(added.ok, true);
  if (added.ok) assert.equal(added.data.tasks[1]!.seq, 2);

  const done = await transitionOk(ctxs.tech, wo.id, "DONE");
  assert.equal(done.status, "DONE");
  const afterDone = await updateTask(ctxs.tech, wo.id, added.ok ? added.data.tasks[1]!.id : firstTask.id, {
    isDone: true,
  });
  assert.equal(afterDone.ok, false);
  if (!afterDone.ok) assert.equal(afterDone.code, "LOCKED");
});

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------

test("WO-22: approval thresholds use env only and boundary values", { skip }, async () => {
  process.env.WO_APPROVAL_CHIEF_ABOVE = "1000000";
  process.env.WO_APPROVAL_BM_ABOVE = "5000000";
  assert.deepEqual(
    requiredRoles({ requiresShutdown: false, estimatedCost: "1000000.00", actualCost: null }),
    [],
  );
  assert.deepEqual(
    requiredRoles({ requiresShutdown: false, estimatedCost: "1000000.01", actualCost: null }),
    ["CHIEF"],
  );
  assert.deepEqual(
    requiredRoles({ requiresShutdown: false, estimatedCost: "5000000.00", actualCost: null }),
    ["CHIEF"],
  );
  assert.deepEqual(
    requiredRoles({ requiresShutdown: false, estimatedCost: "5000000.01", actualCost: null }),
    ["BUILDING_MANAGER", "CHIEF"],
  );
  assert.deepEqual(
    requiredRoles({ requiresShutdown: true, estimatedCost: null, actualCost: null }),
    ["BUILDING_MANAGER"],
  );
  assert.deepEqual(
    requiredRoles({ requiresShutdown: false, estimatedCost: "0", actualCost: "6000000.00" }),
    ["BUILDING_MANAGER", "CHIEF"],
  );

  const asset = await makeAsset();
  const exact = await createWoOk(ctxs.sup, asset.id, { estimatedCost: "1000000.00" });
  assert.deepEqual(approvalSummary(exact), []);
  const aboveChief = await createWoOk(ctxs.sup, asset.id, { estimatedCost: "1000000.01" });
  assert.deepEqual(approvalSummary(aboveChief), ["CHIEF:PENDING"]);
  const aboveBm = await createWoOk(ctxs.sup, asset.id, { estimatedCost: "5000000.01" });
  assert.deepEqual(approvalSummary(aboveBm).sort(), [
    "BUILDING_MANAGER:PENDING",
    "CHIEF:PENDING",
  ]);
});

test("WO-24/25: approval decisions, self/role/scope, cost revisions sync rows", { skip }, async () => {
  const asset = await makeAsset();

  const selfWo = await createWoOk(ctxs.chief, asset.id, { estimatedCost: "2000000.00" });
  const self = await decideApproval(ctxs.chief, selfWo.id, "CHIEF", { decision: "APPROVED" });
  assert.equal(self.ok, false);
  if (!self.ok) assert.equal(self.code, "SELF_APPROVAL");

  const bmRoleWo = await createWoOk(ctxs.sup, asset.id, { estimatedCost: "2000000.00" });
  const wrongRole = await decideApproval(ctxs.bm, bmRoleWo.id, "CHIEF", {
    decision: "APPROVED",
  });
  assert.equal(wrongRole.ok, false);
  if (!wrongRole.ok) assert.equal(wrongRole.code, "WRONG_APPROVER_ROLE");

  const chiefApproved = await decideApproval(ctxs.chief, bmRoleWo.id, "CHIEF", {
    decision: "APPROVED",
  });
  assert.equal(chiefApproved.ok, true);
  const decidedAgain = await decideApproval(ctxs.chief, bmRoleWo.id, "CHIEF", {
    decision: "REJECTED",
  });
  assert.equal(decidedAgain.ok, false);
  if (!decidedAgain.ok) assert.equal(decidedAgain.code, "APPROVAL_NOT_PENDING");

  // Raising cost creates new PENDING row while keeping APPROVED row.
  const raised = await updateWo(ctxs.sup, bmRoleWo.id, {
    estimatedCost: "6000000.00",
    updatedAt: chiefApproved.ok ? chiefApproved.data.updatedAt : bmRoleWo.updatedAt,
  });
  assert.equal(raised.ok, true);
  if (raised.ok) {
    assert.deepEqual(approvalSummary(raised.data).sort(), [
      "BUILDING_MANAGER:PENDING",
      "CHIEF:APPROVED",
    ]);
  }

  // Rejected row resets to PENDING when planner revises cost.
  const rejectedWo = await createWoOk(ctxs.sup, asset.id, { estimatedCost: "2000000.00" });
  const rejected = await decideApproval(ctxs.chief, rejectedWo.id, "CHIEF", {
    decision: "REJECTED",
    note: "Terlalu mahal",
  });
  assert.equal(rejected.ok, true);
  const revised = await updateWo(ctxs.sup, rejectedWo.id, {
    estimatedCost: "1500000.00",
    updatedAt: rejected.ok ? rejected.data.updatedAt : rejectedWo.updatedAt,
  });
  assert.equal(revised.ok, true);
  if (revised.ok) {
    assert.deepEqual(approvalSummary(revised.data), ["CHIEF:PENDING"]);
  }
});

test("WO-26: missing or invalid approval thresholds produce config error", { skip }, async () => {
  const asset = await makeAsset();
  try {
    delete process.env.WO_APPROVAL_CHIEF_ABOVE;
    process.env.WO_APPROVAL_BM_ABOVE = "5000000";
    assert.throws(() => approvalPolicy(), ApprovalConfigError);
    assert.throws(() => approvalPolicy(), /WO_APPROVAL_CHIEF_ABOVE/);
    const missing = await createWo(ctxs.sup, {
      type: "CM",
      assetId: asset.id,
      title: "Konfigurasi kosong",
      priority: "MEDIUM",
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.code, "CONFIG_ERROR");
      const response = woErrorResponse(missing);
      assert.equal(response.status, 500);
      const body = await response.json();
      assert.ok(!JSON.stringify(body).includes("WO_APPROVAL_CHIEF_ABOVE"));
    }

    process.env.WO_APPROVAL_CHIEF_ABOVE = "5000000";
    process.env.WO_APPROVAL_BM_ABOVE = "1000000";
    assert.throws(() => approvalPolicy(), ApprovalConfigError);
    assert.throws(() => approvalPolicy(), /WO_APPROVAL_BM_ABOVE/);
  } finally {
    process.env.WO_APPROVAL_CHIEF_ABOVE = DEFAULT_CHIEF_ABOVE;
    process.env.WO_APPROVAL_BM_ABOVE = DEFAULT_BM_ABOVE;
  }
});

// ---------------------------------------------------------------------------
// Attachments, asset hooks, audit rollback, DELETE 405
// ---------------------------------------------------------------------------

test("WO-28: attachment magic bytes, limits, window, scope, no storageKey leak", { skip }, async () => {
  const assetA = await makeAsset();
  const assetB = await makeAsset({ building: "B" });
  const wo = await createWoOk(ctxs.sup, assetA.id, { assigneeId: users.tech.id });

  const html = await addAttachment(
    ctxs.tech,
    wo.id,
    photo("BEFORE", Buffer.from("<html>bukan gambar</html>"), "evil.jpg"),
  );
  assert.equal(html.ok, false);
  if (!html.ok) assert.equal(html.code, "UNSUPPORTED_FILE_TYPE");

  const tooBig = Buffer.alloc(5 * 1024 * 1024 + 1);
  tooBig[0] = 0xff;
  tooBig[1] = 0xd8;
  tooBig[2] = 0xff;
  const oversize = await addAttachment(ctxs.tech, wo.id, photo("BEFORE", tooBig));
  assert.equal(oversize.ok, false);
  if (!oversize.ok) assert.equal(oversize.code, "FILE_TOO_LARGE");

  // Window: AFTER not allowed while ASSIGNED; BEFORE allowed.
  const wrongWindow = await addAttachment(ctxs.tech, wo.id, photo("AFTER"));
  assert.equal(wrongWindow.ok, false);
  if (!wrongWindow.ok) assert.equal(wrongWindow.code, "INVALID_TRANSITION");

  const detail = await addAttachment(ctxs.tech, wo.id, photo("BEFORE", jpeg(), "../evil.jpg"));
  assert.equal(detail.ok, true);
  const attachmentId = detail.ok ? detail.data.attachments[0]!.id : 0;
  assert.ok(attachmentId > 0);
  if (detail.ok) {
    assert.equal(detail.data.attachments[0]!.originalName, "evil.jpg");
    assert.ok(!JSON.stringify(detail.data).includes("storageKey"));
    const row = await prisma.woAttachment.findUniqueOrThrow({
      where: { id: attachmentId },
      select: { data: true, mimeType: true, sizeBytes: true },
    });
    assert.equal(row.mimeType, "image/jpeg");
    assert.equal(row.sizeBytes, jpeg().length);
    assert.ok(Buffer.from(row.data).equals(jpeg()));
  }

  // PNG and WEBP accepted after start; BEFORE limit is 5.
  await transitionOk(ctxs.tech, wo.id, "IN_PROGRESS");
  for (const kind of ["BEFORE"] as const) {
    for (let i = 1; i < 5; i += 1) {
      const added = await addAttachment(ctxs.tech, wo.id, photo(kind, i % 2 === 0 ? png() : webp()));
      assert.equal(added.ok, true);
    }
  }
  const overBefore = await addAttachment(ctxs.tech, wo.id, photo("BEFORE"));
  assert.equal(overBefore.ok, false);
  if (!overBefore.ok) assert.equal(overBefore.code, "ATTACHMENT_LIMIT");

  // Access through scope; other technician and out-of-scope supervisor get 404.
  const file = await getAttachment(ctxs.tech, wo.id, attachmentId);
  assert.equal(file.ok, true);
  if (file.ok) {
    assert.equal(file.data.mimeType, "image/jpeg");
    assert.ok(file.data.buffer.length > 0);
  }
  const otherTechFile = await getAttachment(ctxs.tech2, wo.id, attachmentId);
  assert.equal(otherTechFile.ok, false);
  if (!otherTechFile.ok) assert.equal(otherTechFile.code, "NOT_FOUND");

  const woB = await createWoOk(ctxs.chief, assetB.id);
  const otherScope = await getAttachment(ctxs.sup, woB.id, attachmentId);
  assert.equal(otherScope.ok, false);
  if (!otherScope.ok) assert.equal(otherScope.code, "NOT_FOUND");

  // Non-uploader cannot delete; uploader can delete.
  const supDelete = await removeAttachment(ctxs.sup, wo.id, attachmentId);
  assert.equal(supDelete.ok, false);
  if (!supDelete.ok) assert.equal(supDelete.code, "FORBIDDEN");
  const selfDelete = await removeAttachment(ctxs.tech, wo.id, attachmentId);
  assert.equal(selfDelete.ok, true);

  // Planner can add OTHER; max 10 OTHER per WO.
  for (let i = 0; i < 10; i += 1) {
    const added = await addAttachment(ctxs.sup, wo.id, photo("OTHER", png()));
    assert.equal(added.ok, true);
  }
  const overOther = await addAttachment(ctxs.sup, wo.id, photo("OTHER", png()));
  assert.equal(overOther.ok, false);
  if (!overOther.ok) assert.equal(overOther.code, "ATTACHMENT_LIMIT");

  // Closed WO locks attachment mutations.
  const afterPhoto = await addAttachment(ctxs.tech, wo.id, photo("AFTER"));
  assert.equal(afterPhoto.ok, true);
  await transitionOk(ctxs.tech, wo.id, "DONE", {
    completionNote: "Pekerjaan telah selesai dan diuji",
  });
  await transitionOk(ctxs.sup, wo.id, "VERIFIED");
  await transitionOk(ctxs.sup, wo.id, "CLOSED");
  const closedUpload = await addAttachment(ctxs.sup, wo.id, photo("OTHER"));
  assert.equal(closedUpload.ok, false);
  if (!closedUpload.ok) assert.equal(closedUpload.code, "LOCKED");
});

test("WO-29: asset retire/relocate blocked while open WO, allowed after terminal", { skip }, async () => {
  const retireAsset = await makeAsset();
  const retireWo = await createWoOk(ctxs.sup, retireAsset.id);
  const retireBlocked = await changeStatus(ctxs.chief, retireAsset.assetCode, {
    to: "RETIRED",
    reason: "Coba pensiun dengan WO terbuka",
  });
  assert.equal(retireBlocked.ok, false);
  if (!retireBlocked.ok) assert.equal(retireBlocked.code, "HAS_OPEN_WORK");
  await transitionOk(ctxs.sup, retireWo.id, "CANCELLED", {
    reason: "WO dibatalkan sebelum pensiun",
  });
  const retired = await changeStatus(ctxs.chief, retireAsset.assetCode, {
    to: "RETIRED",
    reason: "WO sudah dibatalkan",
  });
  assert.equal(retired.ok, true);

  const moveAsset = await makeAsset();
  const moveWo = await createWoOk(ctxs.sup, moveAsset.id);
  const moveBlocked = await updateAsset(ctxs.chief, moveAsset.assetCode, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB.id,
    roomId: fx.roomB.id,
    updatedAt: moveAsset.updatedAt.toISOString(),
  });
  assert.equal(moveBlocked.ok, false);
  if (!moveBlocked.ok) assert.equal(moveBlocked.code, "HAS_OPEN_WORK");
  await transitionOk(ctxs.sup, moveWo.id, "CANCELLED", {
    reason: "WO dibatalkan sebelum pindah",
  });
  const moved = await updateAsset(ctxs.chief, moveAsset.assetCode, {
    buildingId: fx.buildingB.id,
    floorId: fx.floorB.id,
    roomId: fx.roomB.id,
    updatedAt: moveAsset.updatedAt.toISOString(),
  });
  assert.equal(moved.ok, true);
});

test("WO-30: non-status changes audit; audit/log failure rolls back; DELETE 405", { skip }, async () => {
  const asset = await makeAsset();
  const wo = await createWoOk(ctxs.sup, asset.id);
  const updated = await updateWo(ctxs.sup, wo.id, {
    title: "Judul terbaru",
    updatedAt: wo.updatedAt,
  });
  assert.equal(updated.ok, true);
  assert.ok(
    await prisma.auditLog.findFirst({
      where: {
        action: "WO_UPDATE",
        entityType: "work_orders",
        entityId: String(wo.id),
      },
    }),
  );

  // Audit failure rolls back assignment.
  const bogusSup = { ...ctxs.sup, userId: 2_000_000_000 };
  await assert.rejects(() =>
    assignWo(bogusSup, wo.id, { assigneeId: users.tech.id }),
  );
  const afterAuditFail = await prisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
  assert.equal(afterAuditFail.assigneeId, null);
  assert.equal(afterAuditFail.status, "OPEN");

  // Status-log failure rolls back status change.
  const bogusChief = { ...ctxs.chief, userId: 2_000_000_000 };
  await assert.rejects(() =>
    transitionWo(bogusChief, wo.id, {
      to: "CANCELLED",
      reason: "Uji rollback log status",
    }),
  );
  const afterLogFail = await prisma.workOrder.findUniqueOrThrow({ where: { id: wo.id } });
  assert.equal(afterLogFail.status, "OPEN");
  assert.equal(afterLogFail.cancelReason, null);

  const route = await import("../../app/api/work-orders/[id]/route");
  const response = route.DELETE();
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET, PATCH");
});
