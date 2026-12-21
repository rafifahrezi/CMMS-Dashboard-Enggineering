import { randomBytes } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client";
import { hashPassword } from "../lib/auth/password";
import {
  PERMISSION_CATALOG,
  ROLE_NAMES,
  ROLE_PERMISSIONS,
  ROLES,
  type RoleCode,
} from "../lib/authorization/permissions";

const SEED_ROLE_USERS: readonly {
  roleCode: RoleCode;
  employeeCode: string;
  name: string;
  email: string;
  username: string;
  buildingCode?: string;
}[] = [
  {
    roleCode: "CHIEF",
    employeeCode: "CHF-001",
    name: "Chief Engineering",
    email: "chief@engineer.pu",
    username: "chief",
  },
  {
    roleCode: "BUILDING_MANAGER",
    employeeCode: "BM-001",
    name: "Building Manager",
    email: "building.manager@engineer.pu",
    username: "building.manager",
    buildingCode: "GU",
  },
  {
    roleCode: "SUPERVISOR",
    employeeCode: "SPV-001",
    name: "Supervisor Teknik",
    email: "supervisor@engineer.pu",
    username: "supervisor",
    buildingCode: "GU",
  },
  {
    roleCode: "TECHNICIAN",
    employeeCode: "TCH-001",
    name: "Petugas Teknik",
    email: "technician@engineer.pu",
    username: "technician",
    buildingCode: "GU",
  },
];

const APPROVAL_POLICIES = [
  {
    code: "WO_LOW",
    module: "work_order",
    minAmount: 0,
    maxAmount: 5_000_000,
    requiresShutdown: false,
    approverRoles: ["SUPERVISOR"],
    priority: 10,
  },
  {
    code: "WO_MEDIUM",
    module: "work_order",
    minAmount: 5_000_000,
    maxAmount: 25_000_000,
    requiresShutdown: false,
    approverRoles: ["CHIEF"],
    priority: 20,
  },
  {
    code: "WO_HIGH",
    module: "work_order",
    minAmount: 25_000_000,
    maxAmount: null,
    requiresShutdown: false,
    approverRoles: ["CHIEF", "BUILDING_MANAGER"],
    priority: 30,
  },
  {
    code: "WO_SHUTDOWN",
    module: "work_order",
    minAmount: 0,
    maxAmount: null,
    requiresShutdown: true,
    approverRoles: ["CHIEF", "BUILDING_MANAGER"],
    priority: 100,
  },
] as const;

export async function seedAuth(prisma: PrismaClient): Promise<void> {
  console.log("=== AUTH & AUTHORIZATION SEED ===");

  // 1. Roles
  for (const code of ROLES) {
    await prisma.role.upsert({
      where: { code },
      update: { name: ROLE_NAMES[code], isSystem: true },
      create: {
        code,
        name: ROLE_NAMES[code],
        description: `${ROLE_NAMES[code]} role (system)`,
        isSystem: true,
      },
    });
  }
  console.log(`Roles: ${ROLES.length}`);

  // 2. Permissions
  for (const permission of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { code: permission.code },
      update: {
        module: permission.module,
        action: permission.action,
        description: permission.description,
      },
      create: permission,
    });
  }
  console.log(`Permissions: ${PERMISSION_CATALOG.length}`);

  // 3. Role-permission mapping (synced: removed entries are pruned)
  const permissionRows = await prisma.permission.findMany({
    select: { id: true, code: true },
  });
  const permissionIdByCode = new Map(permissionRows.map((p) => [p.code, p.id]));
  for (const code of ROLES) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code } });
    const expectedIds = ROLE_PERMISSIONS[code]
      .map((permCode) => permissionIdByCode.get(permCode))
      .filter((id): id is number => id !== undefined);

    await prisma.rolePermission.deleteMany({
      where: { roleId: role.id, permissionId: { notIn: expectedIds } },
    });
    for (const permissionId of expectedIds) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: { roleId: role.id, permissionId },
        },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }
  console.log("Role permissions: synced");

  // 4. Approval policies (Master Data, editable without code changes)
  for (const policy of APPROVAL_POLICIES) {
    await prisma.approvalPolicy.upsert({
      where: { code: policy.code },
      update: {
        module: policy.module,
        minAmount: policy.minAmount,
        maxAmount: policy.maxAmount,
        requiresShutdown: policy.requiresShutdown,
        approverRoles: [...policy.approverRoles],
        priority: policy.priority,
        isActive: true,
      },
      create: {
        code: policy.code,
        module: policy.module,
        minAmount: policy.minAmount,
        maxAmount: policy.maxAmount,
        requiresShutdown: policy.requiresShutdown,
        approverRoles: [...policy.approverRoles],
        priority: policy.priority,
        isActive: true,
      },
    });
  }
  console.log(`Approval policies: ${APPROVAL_POLICIES.length}`);

  // 5. Initial ADMIN bootstrap
  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL ?? "admin@engineer.pu")
    .trim()
    .toLowerCase();
  const username = (process.env.BOOTSTRAP_ADMIN_USERNAME ?? "admin")
    .trim()
    .toLowerCase();
  const employeeCode = process.env.BOOTSTRAP_ADMIN_EMPLOYEE_CODE ?? "ADM-001";
  const name = process.env.BOOTSTRAP_ADMIN_NAME ?? "Administrator";
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Bootstrap admin already exists: ${email}`);
  } else {
    const envPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    const generated = !envPassword;
    const password =
      envPassword ?? `Pu-${randomBytes(12).toString("base64url")}!9`;
    const adminRole = await prisma.role.findUniqueOrThrow({
      where: { code: "ADMIN" },
    });
    const passwordHash = await hashPassword(password);
    await prisma.user.create({
      data: {
        employeeCode,
        name,
        email,
        username,
        roleId: adminRole.id,
        mustChangePassword: generated || process.env.BOOTSTRAP_ADMIN_FORCE_CHANGE === "true",
        credential: { create: { passwordHash } },
      },
    });
    console.log(`Bootstrap ADMIN created: ${email} / ${username}`);
    if (generated) {
      console.warn(
        `[seed] BOOTSTRAP_ADMIN_PASSWORD tidak diset. Password sementara sekali-tampil: ${password}`,
      );
    }
  }

  // 6. One sample user per operational role
  for (const sample of SEED_ROLE_USERS) {
    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          { email: sample.email },
          { username: sample.username },
          { employeeCode: sample.employeeCode },
        ],
      },
      select: { id: true },
    });
    if (existing) {
      console.log(`Role user already exists: ${sample.email} (${sample.roleCode})`);
      continue;
    }
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: sample.roleCode },
      select: { id: true },
    });
    const building = sample.buildingCode
      ? await prisma.building.findUniqueOrThrow({
          where: { buildingCode: sample.buildingCode },
          select: { id: true },
        })
      : null;
    const password = `Pu-${randomBytes(12).toString("base64url")}!9`;
    const passwordHash = await hashPassword(password);
    await prisma.user.create({
      data: {
        employeeCode: sample.employeeCode,
        name: sample.name,
        email: sample.email,
        username: sample.username,
        roleId: role.id,
        mustChangePassword: true,
        credential: { create: { passwordHash } },
        ...(building
          ? { buildings: { create: [{ buildingId: building.id }] } }
          : {}),
      },
    });
    console.log(
      `Role user created: ${sample.email} / ${sample.username} (${sample.roleCode})`,
    );
    console.warn(
      `[seed] Password sementara sekali-tampil untuk ${sample.email}: ${password}`,
    );
  }
}
