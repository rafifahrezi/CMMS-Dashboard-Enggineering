export const ROLES = [
  "ADMIN",
  "CHIEF",
  "BUILDING_MANAGER",
  "SUPERVISOR",
  "TECHNICIAN",
] as const;

export type RoleCode = (typeof ROLES)[number];

export const ROLE_NAMES: Record<RoleCode, string> = {
  ADMIN: "Administrator",
  CHIEF: "Chief Engineering",
  BUILDING_MANAGER: "Building Manager",
  SUPERVISOR: "Supervisor Teknik",
  TECHNICIAN: "Petugas Teknik",
};

/** Roles with unrestricted building / equipment-family scope. */
export const GLOBAL_SCOPE_ROLES: readonly RoleCode[] = ["ADMIN", "CHIEF"];

/** Roles that must be assigned at least one building. */
export const BUILDING_SCOPED_ROLES: readonly RoleCode[] = [
  "BUILDING_MANAGER",
  "SUPERVISOR",
  "TECHNICIAN",
];

/** Privileged roles that must authenticate with TOTP MFA. */
export const MFA_REQUIRED_ROLES: readonly RoleCode[] = ["ADMIN", "CHIEF"];

/** Roles allowed to approve operational transactions (ADMIN is excluded by policy). */
export const OPERATIONAL_APPROVER_ROLES: readonly RoleCode[] = [
  "CHIEF",
  "BUILDING_MANAGER",
  "SUPERVISOR",
];

export type PermissionDefinition = {
  code: string;
  module: string;
  action: string;
  description: string;
};

const define = (
  module: string,
  action: string,
  description: string,
): PermissionDefinition => ({
  code: `${module}.${action}`,
  module,
  action,
  description,
});

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  define("dashboard", "view", "View dashboard"),
  define("asset", "view", "View assets"),
  define("asset", "create", "Create assets"),
  define("asset", "update", "Update assets"),
  define("asset", "import", "Import assets"),
  define("asset", "export", "Export assets"),
  define("asset", "status.out_of_service", "Set asset out of service"),
  define("asset", "retire.approve", "Approve asset retirement"),
  define("maintenance", "view", "View maintenance / PM"),
  define("maintenance", "create", "Create PM template or schedule"),
  define("maintenance", "update", "Update PM template or schedule"),
  define("maintenance", "schedule.approve", "Approve PM schedule"),
  define("work_request", "view", "View work requests"),
  define("work_request", "create", "Create work requests"),
  define("work_request", "triage", "Triage work requests"),
  define("work_request", "approve", "Approve work requests"),
  define("work_request", "convert", "Convert work request to work order"),
  define("work_order", "view", "View work orders"),
  define("work_order", "create", "Create work orders"),
  define("work_order", "assign", "Assign work orders"),
  define("work_order", "execute", "Execute assigned work orders"),
  define("work_order", "verify", "Verify completed work orders"),
  define("work_order", "close", "Close verified work orders"),
  define("work_order", "reopen", "Reopen closed work orders"),
  define("work_order", "approve", "Approve work orders"),
  define("work_order", "correct", "Apply authorized correction to closed work order"),
  define("inventory", "view", "View inventory"),
  define("inventory", "create", "Create inventory master / request"),
  define("inventory", "adjust", "Perform stock adjustment / opname"),
  define("inventory", "adjust.approve", "Approve stock adjustment"),
  define("inventory", "purchase.approve", "Approve purchase request"),
  define("report", "view", "View reports"),
  define("report", "export", "Export reports"),
  define("master_data", "view", "View master data"),
  define("master_data", "create", "Create master data"),
  define("master_data", "update", "Update master data"),
  define("master_data", "deactivate", "Deactivate master data"),
  define("user", "view", "View users"),
  define("user", "create", "Create users"),
  define("user", "update", "Update users"),
  define("user", "role.assign", "Assign user roles"),
  define("user", "scope.assign", "Assign user building / family scope"),
  define("user", "disable", "Activate / deactivate / lock users"),
  define("user", "session.revoke", "Revoke user sessions"),
  define("audit", "view", "View audit logs"),
] as const;

export type PermissionCode = (typeof PERMISSION_CATALOG)[number]["code"];

export const ALL_PERMISSION_CODES: readonly PermissionCode[] =
  PERMISSION_CATALOG.map((p) => p.code as PermissionCode);

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  ADMIN: [
    "dashboard.view",
    "asset.view",
    "asset.create",
    "asset.update",
    "asset.import",
    "asset.export",
    "maintenance.view",
    "maintenance.create",
    "maintenance.update",
    "work_request.view",
    "work_order.view",
    "work_order.reopen",
    "work_order.correct",
    "inventory.view",
    "inventory.create",
    "report.view",
    "report.export",
    "master_data.view",
    "master_data.create",
    "master_data.update",
    "master_data.deactivate",
    "user.view",
    "user.create",
    "user.update",
    "user.role.assign",
    "user.scope.assign",
    "user.disable",
    "user.session.revoke",
    "audit.view",
  ],
  CHIEF: [
    "dashboard.view",
    "asset.view",
    "asset.create",
    "asset.update",
    "asset.export",
    "asset.status.out_of_service",
    "asset.retire.approve",
    "maintenance.view",
    "maintenance.create",
    "maintenance.update",
    "maintenance.schedule.approve",
    "work_request.view",
    "work_request.create",
    "work_request.triage",
    "work_request.approve",
    "work_request.convert",
    "work_order.view",
    "work_order.create",
    "work_order.assign",
    "work_order.approve",
    "work_order.verify",
    "work_order.close",
    "work_order.reopen",
    "work_order.correct",
    "inventory.view",
    "inventory.create",
    "inventory.adjust",
    "inventory.adjust.approve",
    "inventory.purchase.approve",
    "report.view",
    "report.export",
    "master_data.view",
    "master_data.update",
    "user.view",
  ],
  BUILDING_MANAGER: [
    "dashboard.view",
    "asset.view",
    "asset.export",
    "maintenance.view",
    "maintenance.schedule.approve",
    "work_request.view",
    "work_request.create",
    "work_request.approve",
    "work_order.view",
    "work_order.approve",
    "inventory.view",
    "inventory.purchase.approve",
    "report.view",
    "report.export",
    "master_data.view",
    "user.view",
  ],
  SUPERVISOR: [
    "dashboard.view",
    "asset.view",
    "asset.create",
    "asset.update",
    "asset.status.out_of_service",
    "maintenance.view",
    "maintenance.create",
    "maintenance.update",
    "work_request.view",
    "work_request.create",
    "work_request.triage",
    "work_request.convert",
    "work_order.view",
    "work_order.create",
    "work_order.assign",
    "work_order.verify",
    "work_order.close",
    "work_order.approve",
    "inventory.view",
    "inventory.create",
    "inventory.adjust",
    "report.view",
    "report.export",
    "master_data.view",
  ],
  TECHNICIAN: [
    "dashboard.view",
    "asset.view",
    "maintenance.view",
    "work_request.view",
    "work_request.create",
    "work_order.view",
    "work_order.execute",
    "inventory.view",
    "report.view",
  ],
};

export function isRoleCode(value: string): value is RoleCode {
  return (ROLES as readonly string[]).includes(value);
}
