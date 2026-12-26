import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { canAccessBuilding, hasPermission } from "@/lib/authorization/access-control";
import { recordAudit } from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import { countOpenWorkOrders } from "@/lib/work-orders/queries";
import type { AuthContext } from "@/lib/types/auth";
import {
  NEXT_STATUS,
  SELECTABLE_STATUSES,
  isReservedCode,
  isValidAssetCode,
  normalizeCode,
} from "@/lib/assets/rules";
import {
  assetScope,
  isBuildingInScope,
} from "@/lib/assets/scope";
import type {
  AssetListFilters,
  CreateAssetInput,
  RetireRequestInput,
  RetireResolveInput,
  StatusInput,
  UpdateAssetInput,
} from "@/lib/assets/schemas";

export type AssetStatusValue = "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED";

export type AssetErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "INVALID_LOCATION"
  | "MASTER_INACTIVE"
  | "DUPLICATE_CODE"
  | "READ_ONLY"
  | "STALE"
  | "INVALID_TRANSITION"
  | "RETIRE_REQUEST_EXISTS"
  | "NO_RETIRE_REQUEST"
  | "EXPORT_LIMIT"
  | "HAS_OPEN_WORK";

export type AssetFailure = {
  ok: false;
  code: AssetErrorCode;
  message?: string;
  details?: Record<string, unknown>;
};

export type AssetResult<T> = { ok: true; data: T } | AssetFailure;

const ERROR_STATUS: Record<AssetErrorCode, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 422,
  INVALID_LOCATION: 422,
  MASTER_INACTIVE: 422,
  DUPLICATE_CODE: 409,
  READ_ONLY: 409,
  STALE: 409,
  INVALID_TRANSITION: 409,
  RETIRE_REQUEST_EXISTS: 409,
  NO_RETIRE_REQUEST: 409,
  EXPORT_LIMIT: 422,
  HAS_OPEN_WORK: 409,
};

export function assetErrorResponse(result: AssetFailure): Response {
  return Response.json(
    {
      error: {
        code: result.code,
        message: result.message ?? result.code,
        ...(result.details ? { details: result.details } : {}),
      },
    },
    { status: ERROR_STATUS[result.code] },
  );
}

function fail(
  code: AssetErrorCode,
  message?: string,
  details?: Record<string, unknown>,
): AssetFailure {
  return {
    ok: false,
    code,
    ...(message ? { message } : {}),
    ...(details ? { details } : {}),
  };
}

function can(actor: AuthContext, permission: string): boolean {
  return hasPermission(actor, permission);
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === code
  );
}

function mapPrismaError(error: unknown): AssetFailure | null {
  if (isPrismaError(error, "P2002")) {
    return fail("DUPLICATE_CODE", "Kode aset sudah digunakan");
  }
  if (isPrismaError(error, "P2003")) {
    return fail("INVALID_LOCATION", "Lokasi aset tidak konsisten");
  }
  return null;
}

function metaFields(meta: Partial<AuditMeta> | undefined) {
  return {
    requestId: meta?.requestId ?? null,
    ipAddress: meta?.ipAddress ?? null,
    userAgent: meta?.userAgent ?? null,
  };
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function dateOnly(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

function parseDateInput(value: string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00.000Z`)
    : new Date(value);
}

// ---------------------------------------------------------------------------
// Explicit DTO selects/mappers (never return raw Prisma rows)
// ---------------------------------------------------------------------------

const listSelect = {
  id: true,
  assetCode: true,
  assetName: true,
  noAsset: true,
  status: true,
  manufacturer: true,
  model: true,
  serialNumber: true,
  installationDate: true,
  buildingId: true,
  floorId: true,
  roomId: true,
  categoryId: true,
  equipmentTypeId: true,
  divisionId: true,
  retiredAt: true,
  retireRequestedAt: true,
  building: { select: { id: true, buildingCode: true, buildingName: true } },
  floor: { select: { id: true, floorCode: true, floorName: true } },
  room: { select: { id: true, roomCode: true, roomName: true } },
  category: { select: { id: true, categoryCode: true, categoryName: true } },
  equipmentType: {
    select: {
      id: true,
      equipmentTypeCode: true,
      equipmentTypeName: true,
      equipmentFamily: true,
    },
  },
  division: { select: { id: true, divisionCode: true, divisionName: true } },
} as const;

const detailSelect = {
  ...listSelect,
  description: true,
  createdById: true,
  updatedById: true,
  retireRequestedById: true,
  retireRequestReason: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
  retireRequestedBy: { select: { id: true, name: true } },
} as const;

type ListRow = Prisma.AssetGetPayload<{ select: typeof listSelect }>;
type DetailRow = Prisma.AssetGetPayload<{ select: typeof detailSelect }>;

function mapNested(row: ListRow) {
  return {
    building: {
      ...row.building,
      code: row.building.buildingCode,
      name: row.building.buildingName,
    },
    floor: {
      ...row.floor,
      code: row.floor.floorCode,
      name: row.floor.floorName,
    },
    room: row.room
      ? { ...row.room, code: row.room.roomCode, name: row.room.roomName }
      : null,
    category: {
      ...row.category,
      code: row.category.categoryCode,
      name: row.category.categoryName,
    },
    equipmentType: {
      ...row.equipmentType,
      code: row.equipmentType.equipmentTypeCode,
      name: row.equipmentType.equipmentTypeName,
    },
    division: {
      ...row.division,
      code: row.division.divisionCode,
      name: row.division.divisionName,
    },
  };
}

function mapListRow(row: ListRow) {
  return {
    id: row.id,
    assetCode: row.assetCode,
    assetName: row.assetName,
    noAsset: row.noAsset,
    status: row.status,
    manufacturer: row.manufacturer,
    model: row.model,
    serialNumber: row.serialNumber,
    installationDate: iso(row.installationDate),
    buildingId: row.buildingId,
    floorId: row.floorId,
    roomId: row.roomId,
    categoryId: row.categoryId,
    equipmentTypeId: row.equipmentTypeId,
    divisionId: row.divisionId,
    equipmentFamily: row.equipmentType.equipmentFamily,
    retiredAt: iso(row.retiredAt),
    retireRequestedAt: iso(row.retireRequestedAt),
    ...mapNested(row),
  };
}

export type AssetDetailDto = Omit<AssetListDto, "retireRequestedAt"> & {
  retireRequestedAt?: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  createdById?: number | null;
  updatedById?: number | null;
  createdBy?: { id: number; name: string } | null;
  updatedBy?: { id: number; name: string } | null;
  retireRequestedById?: number | null;
  retireRequestedBy?: { id: number; name: string } | null;
  retireRequestReason?: string | null;
};

function mapDetailRow(
  row: DetailRow,
  includeAudit: boolean,
): AssetDetailDto {
  const base: AssetDetailDto = {
    ...mapListRow(row),
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
  if (!includeAudit) return base;
  return {
    ...base,
    createdById: row.createdById,
    updatedById: row.updatedById,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    retireRequestedById: row.retireRequestedById,
    retireRequestedBy: row.retireRequestedBy,
    retireRequestReason: row.retireRequestReason,
  };
}

export type AssetListDto = ReturnType<typeof mapListRow>;

// ---------------------------------------------------------------------------
// Read operations
// ---------------------------------------------------------------------------

export function buildAssetWhere(
  actor: AuthContext,
  filters: Partial<AssetListFilters> = {},
): Prisma.AssetWhereInput {
  const and: Prisma.AssetWhereInput[] = [assetScope(actor)];
  if (filters.buildingId !== undefined) {
    and.push({ buildingId: filters.buildingId });
  }
  if (filters.floorId !== undefined) and.push({ floorId: filters.floorId });
  if (filters.roomId !== undefined) and.push({ roomId: filters.roomId });
  if (filters.categoryId !== undefined) {
    and.push({ categoryId: filters.categoryId });
  }
  if (filters.typeId !== undefined) {
    and.push({ equipmentTypeId: filters.typeId });
  }
  if (filters.status !== undefined) and.push({ status: filters.status });
  if (filters.pendingRetire) {
    and.push({ retireRequestedAt: { not: null } });
  }
  if (filters.q) {
    const q = filters.q;
    and.push({
      OR: [
        { assetCode: { contains: q, mode: "insensitive" } },
        { noAsset: { contains: q, mode: "insensitive" } },
        { assetName: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  return { AND: and };
}

function orderByFor(
  sort: AssetListFilters["sort"],
  order: "asc" | "desc",
): Prisma.AssetOrderByWithRelationInput[] {
  const direction: Prisma.SortOrder = order;
  const primary: Prisma.AssetOrderByWithRelationInput =
    sort === "assetName"
      ? { assetName: direction }
      : sort === "noAsset"
        ? { noAsset: direction }
        : sort === "installationDate"
          ? { installationDate: direction }
          : sort === "status"
            ? { status: direction }
            : { assetCode: direction };
  return [primary, { id: direction }];
}

export async function listAssets(
  actor: AuthContext,
  filters: AssetListFilters,
): Promise<
  AssetResult<{
    rows: AssetListDto[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!can(actor, "asset.list")) return fail("FORBIDDEN");
  try {
    const where = buildAssetWhere(actor, filters);
    const [total, rows] = await Promise.all([
      prisma.asset.count({ where }),
      prisma.asset.findMany({
        where,
        select: listSelect,
        orderBy: orderByFor(filters.sort, filters.order),
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
      }),
    ]);
    return {
      ok: true,
      data: {
        rows: rows.map(mapListRow),
        total,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    };
  } catch (error) {
    const mapped = mapPrismaError(error);
    if (mapped) return mapped;
    throw error;
  }
}

export async function getAssetStats(
  actor: AuthContext,
): Promise<
  AssetResult<{
    total: number;
    active: number;
    outOfService: number;
    retired: number;
    pendingRetire: number;
  }>
> {
  if (!can(actor, "asset.list")) return fail("FORBIDDEN");
  const scope = assetScope(actor);
  const [total, active, outOfService, retired, pendingRetire] =
    await Promise.all([
      prisma.asset.count({ where: scope }),
      prisma.asset.count({ where: { AND: [scope, { status: "ACTIVE" }] } }),
      prisma.asset.count({
        where: { AND: [scope, { status: "OUT_OF_SERVICE" }] },
      }),
      prisma.asset.count({ where: { AND: [scope, { status: "RETIRED" }] } }),
      prisma.asset.count({
        where: { AND: [scope, { retireRequestedAt: { not: null } }] },
      }),
    ]);
  return {
    ok: true,
    data: { total, active, outOfService, retired, pendingRetire },
  };
}

export type AssetLookupOption = {
  id: number;
  code: string | null;
  name: string;
  parentId: number | null;
};

export async function getAssetFilterOptions(
  actor: AuthContext,
): Promise<
  AssetResult<{
    buildings: AssetLookupOption[];
    categories: AssetLookupOption[];
    equipmentTypes: AssetLookupOption[];
  }>
> {
  if (!can(actor, "asset.list")) return fail("FORBIDDEN");
  const buildingWhere: Prisma.BuildingWhereInput = {
    status: true,
    ...(actor.globalBuildingScope ? {} : { id: { in: actor.buildingIds } }),
  };
  const [buildings, categories, equipmentTypes] = await Promise.all([
    prisma.building.findMany({
      where: buildingWhere,
      orderBy: { buildingName: "asc" },
      select: { id: true, buildingCode: true, buildingName: true },
    }),
    prisma.assetCategory.findMany({
      where: { isActive: true },
      orderBy: { categoryName: "asc" },
      select: { id: true, categoryCode: true, categoryName: true },
    }),
    prisma.equipmentType.findMany({
      where: {
        isActive: true,
        ...(actor.familyRestrictions.length > 0
          ? { equipmentFamily: { in: actor.familyRestrictions } }
          : {}),
      },
      orderBy: { equipmentTypeName: "asc" },
      select: { id: true, equipmentTypeCode: true, equipmentTypeName: true },
    }),
  ]);
  return {
    ok: true,
    data: {
      buildings: buildings.map((row) => ({
        id: row.id,
        code: row.buildingCode,
        name: row.buildingName,
        parentId: null,
      })),
      categories: categories.map((row) => ({
        id: row.id,
        code: row.categoryCode,
        name: row.categoryName,
        parentId: null,
      })),
      equipmentTypes: equipmentTypes.map((row) => ({
        id: row.id,
        code: row.equipmentTypeCode,
        name: row.equipmentTypeName,
        parentId: null,
      })),
    },
  };
}

export async function getAssetByCode(
  actor: AuthContext,
  code: string,
): Promise<AssetResult<AssetDetailDto>> {
  if (!can(actor, "asset.read")) return fail("FORBIDDEN");
  const row = await prisma.asset.findFirst({
    where: { AND: [{ assetCode: code }, assetScope(actor)] },
    select: detailSelect,
  });
  if (!row) return fail("NOT_FOUND", "Aset tidak ditemukan");
  const data = mapDetailRow(row, actor.role !== "TECHNICIAN");
  if (actor.role === "TECHNICIAN") {
    delete data.retireRequestedAt;
  }
  return { ok: true, data };
}

export async function getAssetLabels(
  actor: AuthContext,
  codes: string[],
): Promise<
  AssetResult<{
    labels: { id: number; assetCode: string; assetName: string }[];
    skipped: number;
  }>
> {
  if (!can(actor, "asset.label")) return fail("FORBIDDEN");
  const uniqueCodes = Array.from(new Set(codes));
  if (uniqueCodes.length === 0) {
    return { ok: true, data: { labels: [], skipped: 0 } };
  }
  const rows = await prisma.asset.findMany({
    where: {
      AND: [{ assetCode: { in: uniqueCodes } }, assetScope(actor)],
    },
    select: { id: true, assetCode: true, assetName: true },
  });
  const byCode = new Map(rows.map((row) => [row.assetCode, row]));
  const labels = uniqueCodes
    .map((code) => byCode.get(code))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  return {
    ok: true,
    data: { labels, skipped: uniqueCodes.length - labels.length },
  };
}

export async function exportRows(
  actor: AuthContext,
  filters: AssetListFilters,
  meta?: Partial<AuditMeta>,
): Promise<AssetResult<{ rows: string[][] }>> {
  if (!can(actor, "asset.export")) return fail("FORBIDDEN");
  const where = buildAssetWhere(actor, filters);
  const total = await prisma.asset.count({ where });
  if (total > 10_000) {
    return fail(
      "EXPORT_LIMIT",
      "Hasil export lebih dari 10.000 baris. Persempit filter terlebih dahulu.",
    );
  }
  const rows = await prisma.asset.findMany({
    where,
    select: listSelect,
    orderBy: [{ assetCode: "asc" }, { id: "asc" }],
  });
  await recordAudit(
    {
      actorUserId: actor.userId,
      action: "ASSET_EXPORT",
      module: "asset",
      entityType: "assets",
      entityId: null,
      newValues: {
        filter: filters as unknown as Record<string, unknown>,
        rowCount: rows.length,
      },
      ...metaFields(meta),
    },
  );
  return {
    ok: true,
    data: {
      rows: rows.map((row) => [
        row.assetCode,
        row.noAsset ?? "",
        row.assetName,
        row.building.buildingName,
        row.floor.floorName,
        row.room?.roomName ?? "",
        row.category.categoryName,
        row.equipmentType.equipmentTypeName,
        row.equipmentType.equipmentFamily ?? "",
        row.division.divisionName,
        row.status,
        row.manufacturer ?? "",
        row.model ?? "",
        row.serialNumber ?? "",
        dateOnly(row.installationDate),
      ]),
    },
  };
}

export async function getAssetHistory(
  actor: AuthContext,
  code: string,
  options: { page?: number; pageSize?: number } = {},
): Promise<
  AssetResult<{
    rows: {
      id: number;
      action: string;
      actorName: string | null;
      createdAt: string;
      before: unknown;
      after: unknown;
      reason: string | null;
    }[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!can(actor, "asset.history")) return fail("FORBIDDEN");
  const asset = await prisma.asset.findFirst({
    where: { AND: [{ assetCode: code }, assetScope(actor)] },
    select: { id: true },
  });
  if (!asset) return fail("NOT_FOUND", "Aset tidak ditemukan");
  const page = options.page && options.page > 0 ? options.page : 1;
  const pageSize = Math.min(
    options.pageSize && options.pageSize > 0 ? options.pageSize : 20,
    50,
  );
  const where: Prisma.AuditLogWhereInput = {
    entityType: "assets",
    entityId: String(asset.id),
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        action: true,
        oldValues: true,
        newValues: true,
        reason: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
    }),
  ]);
  return {
    ok: true,
    data: {
      rows: rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorName: row.actor?.name ?? null,
        createdAt: row.createdAt.toISOString(),
        before: row.oldValues,
        after: row.newValues,
        reason: row.reason,
      })),
      total,
      page,
      pageSize,
    },
  };
}

// ---------------------------------------------------------------------------
// Master data validation
// ---------------------------------------------------------------------------

type LocationValues = {
  buildingId: number;
  floorId: number;
  roomId: number | null;
};

type ValidationFailure = AssetFailure;

type MasterCheck = {
  buildingId?: number;
  floorId?: number;
  roomId?: number | null;
  categoryId?: number;
  equipmentTypeId?: number;
  divisionId?: number;
};

type TxLike = Prisma.TransactionClient;

async function validateMasters(
  tx: TxLike,
  input: LocationValues,
  check: {
    requireAllActive: boolean;
    changed?: MasterCheck;
  },
): Promise<ValidationFailure | null> {
  const changed = check.changed ?? {};
  const requireActive = (field: keyof MasterCheck): boolean =>
    check.requireAllActive || changed[field] !== undefined;

  const building = await tx.building.findUnique({
    where: { id: input.buildingId },
    select: { id: true, status: true },
  });
  if (!building) {
    return fail("INVALID_LOCATION", "Gedung tidak ditemukan", {
      field: "buildingId",
    });
  }
  if (requireActive("buildingId") && !building.status) {
    return fail("MASTER_INACTIVE", "Gedung nonaktif", {
      field: "buildingId",
    });
  }

  const floor = await tx.floor.findUnique({
    where: { id: input.floorId },
    select: { id: true, buildingId: true, status: true },
  });
  if (!floor || floor.buildingId !== input.buildingId) {
    return fail("INVALID_LOCATION", "Lantai tidak sesuai dengan gedung", {
      field: "floorId",
    });
  }
  if (requireActive("floorId") && !floor.status) {
    return fail("MASTER_INACTIVE", "Lantai nonaktif", { field: "floorId" });
  }

  if (input.roomId !== null) {
    const room = await tx.room.findUnique({
      where: { id: input.roomId },
      select: { id: true, floorId: true, status: true },
    });
    if (!room || room.floorId !== input.floorId) {
      return fail("INVALID_LOCATION", "Ruang tidak sesuai dengan lantai", {
        field: "roomId",
      });
    }
    if (requireActive("roomId") && !room.status) {
      return fail("MASTER_INACTIVE", "Ruang nonaktif", { field: "roomId" });
    }
  }
  return null;
}

async function validateCatalogMasters(
  tx: TxLike,
  actor: AuthContext,
  values: {
    categoryId: number;
    equipmentTypeId: number;
    divisionId: number;
  },
  changed: MasterCheck,
  requireAllActive: boolean,
): Promise<ValidationFailure | null> {
  const activeFor = (field: keyof MasterCheck) =>
    requireAllActive || changed[field] !== undefined;
  if (activeFor("categoryId")) {
    const category = await tx.assetCategory.findUnique({
      where: { id: values.categoryId },
      select: { id: true, isActive: true },
    });
    if (!category) {
      return fail("INVALID_INPUT", "Kategori tidak ditemukan", {
        field: "categoryId",
      });
    }
    if (!category.isActive) {
      return fail("MASTER_INACTIVE", "Kategori nonaktif", {
        field: "categoryId",
      });
    }
  }
  if (activeFor("equipmentTypeId")) {
    const equipmentType = await tx.equipmentType.findUnique({
      where: { id: values.equipmentTypeId },
      select: { id: true, isActive: true, equipmentFamily: true },
    });
    if (!equipmentType) {
      return fail("INVALID_INPUT", "Tipe equipment tidak ditemukan", {
        field: "equipmentTypeId",
      });
    }
    if (!equipmentType.isActive) {
      return fail("MASTER_INACTIVE", "Tipe equipment nonaktif", {
        field: "equipmentTypeId",
      });
    }
    if (
      actor.familyRestrictions.length > 0 &&
      !actor.familyRestrictions.includes(equipmentType.equipmentFamily ?? "")
    ) {
      return fail("FORBIDDEN", "Tipe equipment di luar scope family Anda", {
        field: "equipmentTypeId",
      });
    }
  }
  if (activeFor("divisionId")) {
    const division = await tx.division.findUnique({
      where: { id: values.divisionId },
      select: { id: true, isActive: true },
    });
    if (!division) {
      return fail("INVALID_INPUT", "Divisi tidak ditemukan", {
        field: "divisionId",
      });
    }
    if (!division.isActive) {
      return fail("MASTER_INACTIVE", "Divisi nonaktif", {
        field: "divisionId",
      });
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Write operations
// ---------------------------------------------------------------------------

export async function createAsset(
  actor: AuthContext,
  input: CreateAssetInput,
  meta?: Partial<AuditMeta>,
): Promise<AssetResult<AssetDetailDto>> {
  if (!can(actor, "asset.write")) return fail("FORBIDDEN");
  if (!isBuildingInScope(actor, input.buildingId)) {
    return fail("FORBIDDEN", "Gedung di luar scope akses Anda");
  }
  const trimmedCode = input.assetCode.trim();
  if (
    !isValidAssetCode(trimmedCode) ||
    isReservedCode(trimmedCode)
  ) {
    return fail("INVALID_INPUT", "Kode aset tidak valid", {
      field: "assetCode",
    });
  }
  const code = normalizeCode(trimmedCode);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const duplicate = await tx.asset.findFirst({
        where: { assetCode: { equals: code, mode: "insensitive" } },
        select: { id: true },
      });
      if (duplicate) {
        return fail("DUPLICATE_CODE", "Kode aset sudah digunakan");
      }
      const location: LocationValues = {
        buildingId: input.buildingId,
        floorId: input.floorId,
        roomId: input.roomId ?? null,
      };
      const locationError = await validateMasters(tx, location, {
        requireAllActive: true,
      });
      if (locationError) return locationError;
      const catalogError = await validateCatalogMasters(
        tx,
        actor,
        input,
        {
          categoryId: input.categoryId,
          equipmentTypeId: input.equipmentTypeId,
          divisionId: input.divisionId,
        },
        true,
      );
      if (catalogError) return catalogError;

      const created = await tx.asset.create({
        data: {
          assetCode: code,
          assetName: input.assetName,
          noAsset: input.noAsset ?? null,
          equipmentTypeId: input.equipmentTypeId,
          categoryId: input.categoryId,
          divisionId: input.divisionId,
          buildingId: input.buildingId,
          floorId: input.floorId,
          roomId: input.roomId ?? null,
          status: "ACTIVE",
          description: input.description ?? null,
          manufacturer: input.manufacturer ?? null,
          model: input.model ?? null,
          serialNumber: input.serialNumber ?? null,
          installationDate: parseDateInput(input.installationDate),
          createdById: actor.userId,
          updatedById: actor.userId,
        },
        select: detailSelect,
      });
      const dto = mapDetailRow(created, true);
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "ASSET_CREATE",
          module: "asset",
          entityType: "assets",
          entityId: created.id,
          newValues: {
            assetCode: dto.assetCode,
            assetName: dto.assetName,
            noAsset: dto.noAsset,
            equipmentTypeId: dto.equipmentTypeId,
            categoryId: dto.categoryId,
            divisionId: dto.divisionId,
            buildingId: dto.buildingId,
            floorId: dto.floorId,
            roomId: dto.roomId,
            description: dto.description,
            manufacturer: dto.manufacturer,
            model: dto.model,
            serialNumber: dto.serialNumber,
            installationDate: input.installationDate ?? null,
            status: dto.status,
          },
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: dto };
    });
    return result;
  } catch (error) {
    const mapped = mapPrismaError(error);
    if (mapped) return mapped;
    throw error;
  }
}

export async function updateAsset(
  actor: AuthContext,
  code: string,
  input: UpdateAssetInput,
  meta?: Partial<AuditMeta>,
): Promise<AssetResult<AssetDetailDto>> {
  if (!can(actor, "asset.write")) return fail("FORBIDDEN");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.asset.findFirst({
        where: { AND: [{ assetCode: code }, assetScope(actor)] },
        select: detailSelect,
      });
      if (!existing) return fail("NOT_FOUND", "Aset tidak ditemukan");
      if (existing.status === "RETIRED") {
        return fail("READ_ONLY", "Aset retired tidak dapat diubah");
      }

      const data: Prisma.AssetUncheckedUpdateManyInput = {};
      const changed: MasterCheck = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};

      const record = (field: string, oldValue: unknown, newValue: unknown) => {
        before[field] = oldValue;
        after[field] = newValue;
      };

      if (input.assetName !== undefined && input.assetName !== existing.assetName) {
        data.assetName = input.assetName;
        record("assetName", existing.assetName, input.assetName);
      }
      if (input.noAsset !== undefined) {
        const next = input.noAsset ?? null;
        if (next !== existing.noAsset) {
          data.noAsset = next;
          record("noAsset", existing.noAsset, next);
        }
      }
      const nullableFields = [
        ["description", input.description, existing.description],
        ["manufacturer", input.manufacturer, existing.manufacturer],
        ["model", input.model, existing.model],
        ["serialNumber", input.serialNumber, existing.serialNumber],
      ] as const;
      for (const [field, incoming, current] of nullableFields) {
        if (incoming === undefined) continue;
        const next = incoming ?? null;
        if (next !== current) {
          (data as Record<string, unknown>)[field] = next;
          record(field, current, next);
        }
      }
      if (input.installationDate !== undefined) {
        const next = parseDateInput(input.installationDate);
        const current = existing.installationDate;
        const same =
          next === null
            ? current === null
            : current !== null && next.getTime() === current.getTime();
        if (!same) {
          data.installationDate = next;
          record("installationDate", iso(current), iso(next));
        }
      }
      const idFields = [
        ["categoryId", input.categoryId, existing.categoryId],
        ["equipmentTypeId", input.equipmentTypeId, existing.equipmentTypeId],
        ["divisionId", input.divisionId, existing.divisionId],
        ["buildingId", input.buildingId, existing.buildingId],
        ["floorId", input.floorId, existing.floorId],
      ] as const;
      for (const [field, incoming, current] of idFields) {
        if (incoming === undefined || incoming === current) continue;
        (data as Record<string, unknown>)[field] = incoming;
        changed[field] = incoming;
        record(field, current, incoming);
      }
      if (input.roomId !== undefined && input.roomId !== existing.roomId) {
        data.roomId = input.roomId;
        changed.roomId = input.roomId;
        record("roomId", existing.roomId, input.roomId);
      }

      if (Object.keys(after).length === 0) {
        return { ok: true as const, data: mapDetailRow(existing, true) };
      }

      if (changed.buildingId !== undefined) {
        if (!can(actor, "asset.relocate_building")) return fail("FORBIDDEN");
        if (!canAccessBuilding(actor, changed.buildingId)) {
          return fail("FORBIDDEN", "Gedung tujuan di luar scope akses Anda");
        }
        if ((await countOpenWorkOrders(tx, existing.id)) > 0) {
          return fail(
            "HAS_OPEN_WORK",
            "Aset masih memiliki Work Order terbuka dan tidak dapat dipindah gedung",
          );
        }
      }

      const location: LocationValues = {
        buildingId: changed.buildingId ?? existing.buildingId,
        floorId: changed.floorId ?? existing.floorId,
        roomId:
          changed.roomId !== undefined ? changed.roomId : existing.roomId,
      };
      const locationChanged =
        changed.buildingId !== undefined ||
        changed.floorId !== undefined ||
        changed.roomId !== undefined;
      if (locationChanged) {
        const locationError = await validateMasters(tx, location, {
          requireAllActive: false,
          changed,
        });
        if (locationError) return locationError;
      }
      const catalogError = await validateCatalogMasters(
        tx,
        actor,
        {
          categoryId: changed.categoryId ?? existing.categoryId,
          equipmentTypeId: changed.equipmentTypeId ?? existing.equipmentTypeId,
          divisionId: changed.divisionId ?? existing.divisionId,
        },
        changed,
        false,
      );
      if (catalogError) return catalogError;

      data.updatedById = actor.userId;
      const updateResult = await tx.asset.updateMany({
        where: { id: existing.id, updatedAt: new Date(input.updatedAt) },
        data,
      });
      if (updateResult.count === 0) {
        return fail(
          "STALE",
          "Data sudah diubah oleh pengguna lain. Muat ulang halaman.",
        );
      }
      const updated = await tx.asset.findUniqueOrThrow({
        where: { id: existing.id },
        select: detailSelect,
      });
      const dto = mapDetailRow(updated, true);
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "ASSET_UPDATE",
          module: "asset",
          entityType: "assets",
          entityId: existing.id,
          oldValues: before,
          newValues: after,
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: dto };
    });
    return result;
  } catch (error) {
    const mapped = mapPrismaError(error);
    if (mapped) return mapped;
    throw error;
  }
}

export async function changeStatus(
  actor: AuthContext,
  code: string,
  input: StatusInput,
  meta?: Partial<AuditMeta>,
): Promise<AssetResult<AssetDetailDto>> {
  if (!can(actor, input.to === "RETIRED" ? "asset.retire" : "asset.oos")) {
    return fail("FORBIDDEN");
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.asset.findFirst({
        where: { AND: [{ assetCode: code }, assetScope(actor)] },
        select: {
          id: true,
          status: true,
        },
      });
      if (!existing) return fail("NOT_FOUND", "Aset tidak ditemukan");
      if (existing.status === "RETIRED") {
        return fail("READ_ONLY", "Aset retired tidak dapat diubah statusnya");
      }
      if (!NEXT_STATUS[existing.status].includes(input.to)) {
        return fail(
          "INVALID_TRANSITION",
          `Transisi status ${existing.status} ke ${input.to} tidak diizinkan`,
        );
      }
      if (input.to === "RETIRED") {
        if ((await countOpenWorkOrders(tx, existing.id)) > 0) {
          return fail(
            "HAS_OPEN_WORK",
            "Aset masih memiliki Work Order terbuka dan tidak dapat dipensiunkan",
          );
        }
      }
      const now = new Date();
      const data: Prisma.AssetUncheckedUpdateManyInput = {
        status: input.to,
        updatedById: actor.userId,
      };
      if (input.to === "RETIRED") {
        data.retiredAt = now;
        data.retireRequestedById = null;
        data.retireRequestedAt = null;
        data.retireRequestReason = null;
      }
      const updateResult = await tx.asset.updateMany({
        where: { id: existing.id, status: existing.status },
        data,
      });
      if (updateResult.count === 0) {
        return fail("STALE", "Status aset sudah berubah. Muat ulang halaman.");
      }
      const updated = await tx.asset.findUniqueOrThrow({
        where: { id: existing.id },
        select: detailSelect,
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "ASSET_STATUS",
          module: "asset",
          entityType: "assets",
          entityId: existing.id,
          oldValues: { status: existing.status },
          newValues: { status: input.to },
          reason: input.reason,
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: mapDetailRow(updated, true) };
    });
    return result;
  } catch (error) {
    const mapped = mapPrismaError(error);
    if (mapped) return mapped;
    throw error;
  }
}

export async function requestRetire(
  actor: AuthContext,
  code: string,
  input: RetireRequestInput,
  meta?: Partial<AuditMeta>,
): Promise<AssetResult<AssetDetailDto>> {
  if (!can(actor, "asset.retire_request")) return fail("FORBIDDEN");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.asset.findFirst({
        where: { AND: [{ assetCode: code }, assetScope(actor)] },
        select: { id: true, status: true, retireRequestedAt: true },
      });
      if (!existing) return fail("NOT_FOUND", "Aset tidak ditemukan");
      if (existing.status === "RETIRED") {
        return fail("READ_ONLY", "Aset sudah retired");
      }
      if (existing.retireRequestedAt !== null) {
        return fail(
          "RETIRE_REQUEST_EXISTS",
          "Usulan pensiun sudah ada untuk aset ini",
        );
      }
      const updateResult = await tx.asset.updateMany({
        where: {
          id: existing.id,
          status: { in: ["ACTIVE", "OUT_OF_SERVICE"] },
          retireRequestedAt: null,
        },
        data: {
          retireRequestedById: actor.userId,
          retireRequestedAt: new Date(),
          retireRequestReason: input.reason,
          updatedById: actor.userId,
        },
      });
      if (updateResult.count === 0) {
        return fail("STALE", "Data aset sudah berubah. Muat ulang halaman.");
      }
      const updated = await tx.asset.findUniqueOrThrow({
        where: { id: existing.id },
        select: detailSelect,
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: "ASSET_RETIRE_REQUEST",
          module: "asset",
          entityType: "assets",
          entityId: existing.id,
          newValues: {
            retireRequestedById: actor.userId,
            retireRequestReason: input.reason,
          },
          reason: input.reason,
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: mapDetailRow(updated, true) };
    });
    return result;
  } catch (error) {
    const mapped = mapPrismaError(error);
    if (mapped) return mapped;
    throw error;
  }
}

export async function resolveRetire(
  actor: AuthContext,
  code: string,
  input: RetireResolveInput,
  meta?: Partial<AuditMeta>,
): Promise<AssetResult<AssetDetailDto>> {
  const isChiefApprover = hasPermission(actor, "asset.retire");
  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.asset.findFirst({
        where: { AND: [{ assetCode: code }, assetScope(actor)] },
        select: {
          id: true,
          retireRequestedById: true,
          retireRequestedAt: true,
        },
      });
      if (!existing) return fail("NOT_FOUND", "Aset tidak ditemukan");
      if (existing.retireRequestedAt === null) {
        return fail(
          "NO_RETIRE_REQUEST",
          "Tidak ada usulan pensiun untuk aset ini",
        );
      }
      const isRequester = existing.retireRequestedById === actor.userId;
      if (!isChiefApprover && !isRequester) {
        return fail("FORBIDDEN");
      }
      const isReject = isChiefApprover && !isRequester;
      const reason = input.reason?.trim() ?? "";
      if (isReject && reason.length < 5) {
        return fail(
          "INVALID_INPUT",
          "Alasan penolakan wajib diisi minimal 5 karakter",
          { field: "reason" },
        );
      }
      const updateResult = await tx.asset.updateMany({
        where: {
          id: existing.id,
          retireRequestedAt: { not: null },
        },
        data: {
          retireRequestedById: null,
          retireRequestedAt: null,
          retireRequestReason: null,
          updatedById: actor.userId,
        },
      });
      if (updateResult.count === 0) {
        return fail("STALE", "Usulan pensiun sudah berubah");
      }
      const updated = await tx.asset.findUniqueOrThrow({
        where: { id: existing.id },
        select: detailSelect,
      });
      await recordAudit(
        {
          actorUserId: actor.userId,
          action: isReject ? "ASSET_RETIRE_REJECT" : "ASSET_RETIRE_CANCEL",
          module: "asset",
          entityType: "assets",
          entityId: existing.id,
          oldValues: {
            retireRequestedById: existing.retireRequestedById,
          },
          newValues: { retireRequestedById: null },
          ...(reason ? { reason } : {}),
          ...metaFields(meta),
        },
        tx,
      );
      return { ok: true as const, data: mapDetailRow(updated, true) };
    });
    return result;
  } catch (error) {
    const mapped = mapPrismaError(error);
    if (mapped) return mapped;
    throw error;
  }
}

/** Count active/total assets for a master-data row (used by master-data delete guards). */
export async function countMasterAssetUsage(
  tx: Prisma.TransactionClient,
  where: Prisma.AssetWhereInput,
): Promise<{ activeAssets: number; totalAssets: number }> {
  const [activeAssets, totalAssets] = await Promise.all([
    tx.asset.count({ where: { AND: [where, { status: "ACTIVE" }] } }),
    tx.asset.count({ where }),
  ]);
  return { activeAssets, totalAssets };
}

// ---------------------------------------------------------------------------
// Selectable asset helpers for Work Request
// ---------------------------------------------------------------------------

/** Assets from WR/WO/PM modules share SELECTABLE_STATUSES (ACTIVE, OUT_OF_SERVICE). */
const WR_SELECTABLE_STATUSES = SELECTABLE_STATUSES;

/**
 * Return a selectable asset inside the actor's scope, or null when the asset
 * does not exist, is out of scope, or is not selectable.
 */
export async function getSelectableAsset(
  actor: AuthContext,
  assetId: number,
): Promise<{ id: number; assetCode: string; assetName: string; buildingId: number; status: AssetStatusValue } | null> {
  if (!hasPermission(actor, "asset.read")) return null;
  const scope = assetScope(actor);
  return prisma.asset.findFirst({
    where: {
      AND: [
        { id: assetId, status: { in: [...WR_SELECTABLE_STATUSES] } },
        scope,
      ],
    },
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      buildingId: true,
      status: true,
    },
  });
}

/** Search selectable assets for WR creation (requires floorId). */
export async function searchSelectableAssets(
  actor: AuthContext,
  options: { buildingId: number; floorId: number; roomId?: number | null; q?: string },
): Promise<{ id: number; assetCode: string; assetName: string; typeName: string; roomName: string | null }[]> {
  if (!hasPermission(actor, "asset.read")) return [];
  const { buildingId, floorId, roomId, q } = options;
  const scope = assetScope(actor);
  const where: Prisma.AssetWhereInput = {
    AND: [
      {
        status: { in: [...WR_SELECTABLE_STATUSES] },
        buildingId,
        floorId,
        ...(roomId !== undefined && roomId !== null ? { roomId } : {}),
        ...(q
          ? {
              OR: [
                { assetCode: { contains: q, mode: "insensitive" } },
                { assetName: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      scope,
    ],
  };
  const rows = await prisma.asset.findMany({
    where,
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      equipmentType: { select: { equipmentTypeName: true } },
      room: { select: { roomName: true } },
    },
    orderBy: { assetCode: "asc" },
    take: 20,
  });
  return rows.map((row) => ({
    id: row.id,
    assetCode: row.assetCode,
    assetName: row.assetName,
    typeName: row.equipmentType.equipmentTypeName,
    roomName: row.room?.roomName ?? null,
  }));
}
