import type { Prisma } from "@/generated/prisma/client";
import {
  isRoleCode,
  type RoleCode,
} from "@/lib/authorization/permissions";
import type { AuthContext } from "@/lib/types/auth";

export const USER_PAGE_SIZE = 20;
export const USER_PAGE_SIZE_MAX = 100;

export const USER_STATUS_FILTERS = ["ACTIVE", "INACTIVE", "LOCKED"] as const;
export type UserStatusFilter = (typeof USER_STATUS_FILTERS)[number];

export const USER_SORT_FIELDS = [
  "employeeCode",
  "name",
  "email",
  "role",
  "status",
  "lastLoginAt",
  "createdAt",
] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export type UserListFilters = {
  q?: string;
  role?: RoleCode;
  status?: UserStatusFilter;
  buildingId?: number;
  sort: UserSortField;
  order: "asc" | "desc";
  page: number;
  pageSize: number;
};

export type UserListParseResult = {
  filters: UserListFilters;
  invalid: boolean;
};

function positiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function parseUserListFilters(
  params: URLSearchParams,
): UserListParseResult {
  let invalid = false;
  const qRaw = params.get("q")?.trim();
  const q = qRaw ? qRaw.slice(0, 100) : undefined;

  const roleRaw = params.get("role")?.trim();
  let role: RoleCode | undefined;
  if (roleRaw) {
    if (isRoleCode(roleRaw)) role = roleRaw;
    else invalid = true;
  }

  const statusRaw = params.get("status")?.trim();
  let status: UserStatusFilter | undefined;
  if (statusRaw) {
    if ((USER_STATUS_FILTERS as readonly string[]).includes(statusRaw)) {
      status = statusRaw as UserStatusFilter;
    } else {
      invalid = true;
    }
  }

  const buildingRaw = params.get("buildingId");
  let buildingId: number | undefined;
  if (buildingRaw !== null && buildingRaw !== "") {
    buildingId = positiveInt(buildingRaw);
    if (buildingId === undefined) invalid = true;
  }

  const sortRaw = params.get("sort")?.trim();
  const sort: UserSortField = (USER_SORT_FIELDS as readonly string[]).includes(
    sortRaw ?? "",
  )
    ? (sortRaw as UserSortField)
    : "name";

  const order: "asc" | "desc" =
    params.get("order")?.trim().toLowerCase() === "desc" ? "desc" : "asc";

  const pageRaw = positiveInt(params.get("page"));
  const page = pageRaw ?? 1;

  const pageSizeRaw = positiveInt(params.get("pageSize"));
  const pageSize =
    pageSizeRaw !== undefined
      ? Math.min(pageSizeRaw, USER_PAGE_SIZE_MAX)
      : USER_PAGE_SIZE;

  return {
    filters: { q, role, status, buildingId, sort, order, page, pageSize },
    invalid,
  };
}

/** Server-side data scope for user reads. Global roles see all users. */
export function userScopeWhere(
  ctx: AuthContext | null | undefined,
): Prisma.UserWhereInput {
  if (!ctx) return { id: { in: [] } };
  if (ctx.globalBuildingScope) return {};
  return { buildings: { some: { buildingId: { in: [...ctx.buildingIds] } } } };
}

export function userStatusWhere(
  status: UserStatusFilter,
  now: Date = new Date(),
): Prisma.UserWhereInput {
  if (status === "INACTIVE") return { isActive: false };
  if (status === "LOCKED") {
    return {
      isActive: true,
      OR: [{ isLocked: true }, { lockedUntil: { gt: now } }],
    };
  }
  return {
    isActive: true,
    isLocked: false,
    OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
  };
}

export function userListWhere(
  ctx: AuthContext | null | undefined,
  filters: Partial<UserListFilters>,
  now: Date = new Date(),
): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [userScopeWhere(ctx)];
  if (filters.q) {
    const contains = filters.q;
    and.push({
      OR: [
        { employeeCode: { contains, mode: "insensitive" } },
        { name: { contains, mode: "insensitive" } },
        { email: { contains, mode: "insensitive" } },
        { username: { contains, mode: "insensitive" } },
      ],
    });
  }
  if (filters.role) {
    and.push({ role: { code: filters.role } });
  }
  if (filters.status) {
    and.push(userStatusWhere(filters.status, now));
  }
  if (filters.buildingId !== undefined) {
    and.push({ buildings: { some: { buildingId: filters.buildingId } } });
  }
  return { AND: and };
}

export function userOrderBy(
  filters: Pick<UserListFilters, "sort" | "order">,
): Prisma.UserOrderByWithRelationInput[] {
  const { sort, order } = filters;
  if (sort === "role") return [{ role: { code: order } }, { name: "asc" }];
  if (sort === "status") {
    return [{ isActive: order }, { isLocked: order }, { name: "asc" }];
  }
  return [{ [sort]: order }, { id: "asc" }];
}

export function userFiltersToSearchParams(
  filters: Partial<UserListFilters>,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.role) params.set("role", filters.role);
  if (filters.status) params.set("status", filters.status);
  if (filters.buildingId !== undefined) {
    params.set("buildingId", String(filters.buildingId));
  }
  if (filters.sort && filters.sort !== "name") params.set("sort", filters.sort);
  if (filters.order && filters.order !== "asc") params.set("order", filters.order);
  if (filters.pageSize && filters.pageSize !== USER_PAGE_SIZE) {
    params.set("pageSize", String(filters.pageSize));
  }
  return params;
}
