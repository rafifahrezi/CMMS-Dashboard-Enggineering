import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  canAccessBuilding,
  hasPermission,
} from "@/lib/authorization/access-control";
import { recordAudit } from "@/lib/security/audit";
import type { AuditMeta } from "@/lib/security/request-meta";
import {
  createSchemas,
  parseMasterListQuery,
  statusSchema,
  updateSchemas,
  type MasterListQuery,
} from "@/lib/master/schemas";
import {
  ENTITY_CONFIGS,
  toAuditValues,
  type MasterDetail,
  type MasterDto,
  type MasterEntitySlug,
  type MasterUsage,
} from "@/lib/master/registry";
import type { AuthContext } from "@/lib/types/auth";

export type MasterErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "DUPLICATE"
  | "IN_USE"
  | "CONFIRM_REQUIRED"
  | "PARENT_INACTIVE"
  | "PARENT_NOT_FOUND"
  | "STALE"
  | "CONFLICT";

export type MasterResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: MasterErrorCode;
      message?: string;
      details?: Record<string, unknown>;
    };

type Meta = Partial<AuditMeta> | undefined;

export type MasterLookupRow = {
  id: number;
  code: string | null;
  name: string;
  parentId: number | null;
};

const buildingInclude = {
  building: {
    select: { buildingCode: true, buildingName: true, status: true },
  },
} as const;

const roomInclude = {
  floor: {
    select: {
      floorCode: true,
      floorName: true,
      status: true,
      buildingId: true,
      building: {
        select: { buildingCode: true, buildingName: true, status: true },
      },
    },
  },
} as const;

function fail(
  code: MasterErrorCode,
  message?: string,
  details?: Record<string, unknown>,
): MasterResult<never> {
  return { ok: false, code, ...(message ? { message } : {}), ...(details ? { details } : {}) };
}

function metaFields(meta: Meta) {
  return {
    requestId: meta?.requestId ?? null,
    ipAddress: meta?.ipAddress ?? null,
    userAgent: meta?.userAgent ?? null,
  };
}

function isUniqueError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

function isSerializationError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2034"
  );
}

async function runSerializable<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (attempt === 0 && isSerializationError(error)) continue;
      if (isSerializationError(error)) return null;
      throw error;
    }
  }
  return null;
}

function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed.length > 0 ? trimmed : null;
}

function canReadBuilding(ctx: AuthContext, buildingId: number): boolean {
  return canAccessBuilding(ctx, buildingId);
}

function parseDate(value: string): Date {
  return new Date(value);
}

function canReadRow(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  row: MasterDetail,
): boolean {
  switch (slug) {
    case "buildings":
      return canReadBuilding(ctx, row.id);
    case "floors":
    case "rooms":
      return canReadBuilding(ctx, row.buildingId ?? -1);
    case "asset-categories":
    case "equipment-types":
    case "divisions":
      return true;
  }
}

function buildingOrder(
  sort: string | undefined,
  order: Prisma.SortOrder,
): Prisma.BuildingOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ buildingName: order }];
    case "updatedAt":
      return [{ updatedAt: order }];
    default:
      return [{ buildingCode: order }];
  }
}

function floorOrderBy(
  sort: string | undefined,
  order: Prisma.SortOrder,
): Prisma.FloorOrderByWithRelationInput[] {
  switch (sort) {
    case "code":
      return [{ floorCode: order }];
    case "name":
      return [{ floorName: order }];
    case "updatedAt":
      return [{ updatedAt: order }];
    default:
      return [{ floorOrder: order }, { floorCode: "asc" }];
  }
}

function roomOrderBy(
  sort: string | undefined,
  order: Prisma.SortOrder,
): Prisma.RoomOrderByWithRelationInput[] {
  switch (sort) {
    case "code":
      return [{ roomCode: order }];
    case "updatedAt":
      return [{ updatedAt: order }];
    default:
      return [{ roomName: order }];
  }
}

function categoryOrderBy(
  sort: string | undefined,
  order: Prisma.SortOrder,
): Prisma.AssetCategoryOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ categoryName: order }];
    case "updatedAt":
      return [{ updatedAt: order }];
    default:
      return [{ categoryCode: order }];
  }
}

function typeOrderBy(
  sort: string | undefined,
  order: Prisma.SortOrder,
): Prisma.EquipmentTypeOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ equipmentTypeName: order }];
    case "family":
      return [{ equipmentFamily: order }];
    case "updatedAt":
      return [{ updatedAt: order }];
    default:
      return [{ equipmentTypeCode: order }];
  }
}

function divisionOrderBy(
  sort: string | undefined,
  order: Prisma.SortOrder,
): Prisma.DivisionOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ divisionName: order }];
    case "updatedAt":
      return [{ updatedAt: order }];
    default:
      return [{ divisionCode: order }];
  }
}

function validateSort(
  slug: MasterEntitySlug,
  sort: string | undefined,
): boolean {
  if (!sort) return true;
  return ENTITY_CONFIGS[slug].sortOptions.some((option) => option.value === sort);
}

async function loadDetail(
  slug: MasterEntitySlug,
  id: number,
): Promise<MasterDetail | null> {
  switch (slug) {
    case "buildings": {
      const row = await prisma.building.findUnique({ where: { id } });
      if (!row) return null;
      return { ...ENTITY_CONFIGS.buildings.toDto(row), usage: await ENTITY_CONFIGS.buildings.usage(prisma, id) };
    }
    case "floors": {
      const row = await prisma.floor.findUnique({
        where: { id },
        include: buildingInclude,
      });
      if (!row) return null;
      return { ...ENTITY_CONFIGS.floors.toDto(row), usage: await ENTITY_CONFIGS.floors.usage(prisma, id) };
    }
    case "rooms": {
      const row = await prisma.room.findUnique({
        where: { id },
        include: roomInclude,
      });
      if (!row) return null;
      return { ...ENTITY_CONFIGS.rooms.toDto(row), usage: await ENTITY_CONFIGS.rooms.usage(prisma, id) };
    }
    case "asset-categories": {
      const row = await prisma.assetCategory.findUnique({ where: { id } });
      if (!row) return null;
      return {
        ...ENTITY_CONFIGS["asset-categories"].toDto(row),
        usage: await ENTITY_CONFIGS["asset-categories"].usage(prisma, id),
      };
    }
    case "equipment-types": {
      const row = await prisma.equipmentType.findUnique({ where: { id } });
      if (!row) return null;
      return {
        ...ENTITY_CONFIGS["equipment-types"].toDto(row),
        usage: await ENTITY_CONFIGS["equipment-types"].usage(prisma, id),
      };
    }
    case "divisions": {
      const row = await prisma.division.findUnique({ where: { id } });
      if (!row) return null;
      return {
        ...ENTITY_CONFIGS.divisions.toDto(row),
        usage: await ENTITY_CONFIGS.divisions.usage(prisma, id),
      };
    }
  }
}

export async function listMasterData(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  filters: MasterListQuery,
): Promise<
  MasterResult<{
    rows: MasterDto[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  if (!hasPermission(ctx, "master_data.view")) return fail("FORBIDDEN");
  if (!validateSort(slug, filters.sort)) {
    return fail("INVALID_INPUT", "sort tidak valid");
  }
  if (slug !== "floors" && filters.buildingId !== undefined) {
    return fail("INVALID_INPUT", "buildingId hanya untuk entitas floors");
  }
  if (slug !== "rooms" && filters.floorId !== undefined) {
    return fail("INVALID_INPUT", "floorId hanya untuk entitas rooms");
  }
  if (filters.buildingId !== undefined && !canReadBuilding(ctx, filters.buildingId)) {
    return fail("NOT_FOUND");
  }
  if (filters.floorId !== undefined) {
    const floor = await prisma.floor.findUnique({
      where: { id: filters.floorId },
      select: { buildingId: true },
    });
    if (!floor || !canReadBuilding(ctx, floor.buildingId)) {
      return fail("NOT_FOUND");
    }
    if (filters.buildingId !== undefined && floor.buildingId !== filters.buildingId) {
      return fail("INVALID_INPUT", "floorId bukan milik buildingId");
    }
  }

  const page = Math.max(1, filters.page);
  const pageSize = Math.min(Math.max(1, filters.pageSize), 100);
  const skip = (page - 1) * pageSize;
  const order = filters.order ?? "asc";
  const q = filters.q;

  switch (slug) {
    case "buildings": {
      const where: Prisma.BuildingWhereInput = {
        ...(ctx.globalBuildingScope ? {} : { id: { in: ctx.buildingIds } }),
        ...(q
          ? {
              OR: [
                { buildingCode: { contains: q, mode: "insensitive" } },
                { buildingName: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.status === "all" ? {} : { status: filters.status === "active" }),
      };
      const [rows, total] = await Promise.all([
        prisma.building.findMany({
          where,
          orderBy: buildingOrder(filters.sort, order),
          skip,
          take: pageSize,
        }),
        prisma.building.count({ where }),
      ]);
      return {
        ok: true,
        data: {
          rows: rows.map(ENTITY_CONFIGS.buildings.toDto),
          total,
          page,
          pageSize,
        },
      };
    }
    case "floors": {
      const where: Prisma.FloorWhereInput = {
        ...(ctx.globalBuildingScope
          ? {}
          : { buildingId: { in: ctx.buildingIds } }),
        ...(filters.buildingId !== undefined
          ? { buildingId: filters.buildingId }
          : {}),
        ...(q
          ? {
              OR: [
                { floorCode: { contains: q, mode: "insensitive" } },
                { floorName: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.status === "all" ? {} : { status: filters.status === "active" }),
      };
      const [rows, total] = await Promise.all([
        prisma.floor.findMany({
          where,
          include: buildingInclude,
          orderBy: floorOrderBy(filters.sort, order),
          skip,
          take: pageSize,
        }),
        prisma.floor.count({ where }),
      ]);
      return {
        ok: true,
        data: {
          rows: rows.map(ENTITY_CONFIGS.floors.toDto),
          total,
          page,
          pageSize,
        },
      };
    }
    case "rooms": {
      const floorFilter: Prisma.FloorWhereInput = {
        ...(ctx.globalBuildingScope
          ? {}
          : { buildingId: { in: ctx.buildingIds } }),
        ...(filters.buildingId !== undefined
          ? { buildingId: filters.buildingId }
          : {}),
      };
      const where: Prisma.RoomWhereInput = {
        ...(Object.keys(floorFilter).length > 0 ? { floor: floorFilter } : {}),
        ...(filters.floorId !== undefined ? { floorId: filters.floorId } : {}),
        ...(q
          ? {
              OR: [
                { roomCode: { contains: q, mode: "insensitive" } },
                { roomName: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.status === "all" ? {} : { status: filters.status === "active" }),
      };
      const [rows, total] = await Promise.all([
        prisma.room.findMany({
          where,
          include: roomInclude,
          orderBy: roomOrderBy(filters.sort, order),
          skip,
          take: pageSize,
        }),
        prisma.room.count({ where }),
      ]);
      return {
        ok: true,
        data: {
          rows: rows.map(ENTITY_CONFIGS.rooms.toDto),
          total,
          page,
          pageSize,
        },
      };
    }
    case "asset-categories": {
      const where: Prisma.AssetCategoryWhereInput = {
        ...(q
          ? {
              OR: [
                { categoryCode: { contains: q, mode: "insensitive" } },
                { categoryName: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.status === "all"
          ? {}
          : { isActive: filters.status === "active" }),
      };
      const [rows, total] = await Promise.all([
        prisma.assetCategory.findMany({
          where,
          orderBy: categoryOrderBy(filters.sort, order),
          skip,
          take: pageSize,
        }),
        prisma.assetCategory.count({ where }),
      ]);
      return {
        ok: true,
        data: {
          rows: rows.map(ENTITY_CONFIGS["asset-categories"].toDto),
          total,
          page,
          pageSize,
        },
      };
    }
    case "equipment-types": {
      const where: Prisma.EquipmentTypeWhereInput = {
        ...(q
          ? {
              OR: [
                { equipmentTypeCode: { contains: q, mode: "insensitive" } },
                { equipmentTypeName: { contains: q, mode: "insensitive" } },
                { equipmentFamily: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.status === "all"
          ? {}
          : { isActive: filters.status === "active" }),
      };
      const [rows, total] = await Promise.all([
        prisma.equipmentType.findMany({
          where,
          orderBy: typeOrderBy(filters.sort, order),
          skip,
          take: pageSize,
        }),
        prisma.equipmentType.count({ where }),
      ]);
      return {
        ok: true,
        data: {
          rows: rows.map(ENTITY_CONFIGS["equipment-types"].toDto),
          total,
          page,
          pageSize,
        },
      };
    }
    case "divisions": {
      const where: Prisma.DivisionWhereInput = {
        ...(q
          ? {
              OR: [
                { divisionCode: { contains: q, mode: "insensitive" } },
                { divisionName: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(filters.status === "all"
          ? {}
          : { isActive: filters.status === "active" }),
      };
      const [rows, total] = await Promise.all([
        prisma.division.findMany({
          where,
          orderBy: divisionOrderBy(filters.sort, order),
          skip,
          take: pageSize,
        }),
        prisma.division.count({ where }),
      ]);
      return {
        ok: true,
        data: {
          rows: rows.map(ENTITY_CONFIGS.divisions.toDto),
          total,
          page,
          pageSize,
        },
      };
    }
  }
}

export async function getMasterData(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  id: number,
): Promise<MasterResult<MasterDetail>> {
  if (!hasPermission(ctx, "master_data.view")) return fail("FORBIDDEN");
  const detail = await loadDetail(slug, id);
  if (!detail) return fail("NOT_FOUND");
  if (!canReadRow(ctx, slug, detail)) {
    return fail("NOT_FOUND");
  }
  return { ok: true, data: detail };
}

export async function createMasterData(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  input: unknown,
  meta?: Meta,
): Promise<MasterResult<MasterDto>> {
  if (!hasPermission(ctx, "master_data.create")) return fail("FORBIDDEN");
  const metaValues = metaFields(meta);

  try {
    switch (slug) {
      case "buildings": {
        const parsed = createSchemas.buildings.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data gedung tidak valid");
        const code = normalizeCode(parsed.data.code);
        const duplicate = await prisma.building.findFirst({
          where: { buildingCode: { equals: code, mode: "insensitive" } },
          select: { id: true },
        });
        if (duplicate) return fail("DUPLICATE", "Kode gedung sudah digunakan");
        return await prisma.$transaction(async (tx) => {
          const row = await tx.building.create({
            data: {
              buildingCode: code,
              buildingName: normalizeName(parsed.data.name),
              description: normalizeText(parsed.data.description),
            },
          });
          const dto = ENTITY_CONFIGS.buildings.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_CREATE",
              module: "master_data",
              entityType: slug,
              entityId: row.id,
              newValues: toAuditValues(dto),
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "floors": {
        const parsed = createSchemas.floors.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data lantai tidak valid");
        const parent = await prisma.building.findUnique({
          where: { id: parsed.data.buildingId },
          select: { id: true, status: true },
        });
        if (!parent) return fail("PARENT_NOT_FOUND", "Gedung tidak ditemukan");
        if (!canReadBuilding(ctx, parent.id)) return fail("NOT_FOUND");
        if (!parent.status) return fail("PARENT_INACTIVE", "Gedung induk nonaktif");
        const code = normalizeCode(parsed.data.code);
        const duplicate = await prisma.floor.findFirst({
          where: {
            buildingId: parent.id,
            floorCode: { equals: code, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (duplicate) return fail("DUPLICATE", "Kode lantai sudah digunakan di gedung ini");
        return await prisma.$transaction(async (tx) => {
          const row = await tx.floor.create({
            data: {
              buildingId: parent.id,
              floorCode: code,
              floorName: normalizeName(parsed.data.name),
              floorOrder: parsed.data.floorOrder ?? 0,
            },
            include: buildingInclude,
          });
          const dto = ENTITY_CONFIGS.floors.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_CREATE",
              module: "master_data",
              entityType: slug,
              entityId: row.id,
              newValues: toAuditValues(dto),
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "rooms": {
        const parsed = createSchemas.rooms.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data ruang tidak valid");
        const parent = await prisma.floor.findUnique({
          where: { id: parsed.data.floorId },
          select: {
            id: true,
            buildingId: true,
            status: true,
            building: { select: { status: true } },
          },
        });
        if (!parent) return fail("PARENT_NOT_FOUND", "Lantai tidak ditemukan");
        if (!canReadBuilding(ctx, parent.buildingId)) return fail("NOT_FOUND");
        if (!parent.status || !parent.building.status) {
          return fail("PARENT_INACTIVE", "Lantai atau gedung induk nonaktif");
        }
        const name = normalizeName(parsed.data.name);
        const duplicate = await prisma.room.findFirst({
          where: {
            floorId: parent.id,
            roomName: { equals: name, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (duplicate) return fail("DUPLICATE", "Nama ruang sudah digunakan di lantai ini");
        return await prisma.$transaction(async (tx) => {
          const row = await tx.room.create({
            data: {
              floorId: parent.id,
              roomCode: parsed.data.code ? normalizeCode(parsed.data.code) : null,
              roomName: name,
              roomType: normalizeText(parsed.data.roomType),
              description: normalizeText(parsed.data.description),
            },
            include: roomInclude,
          });
          const dto = ENTITY_CONFIGS.rooms.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_CREATE",
              module: "master_data",
              entityType: slug,
              entityId: row.id,
              newValues: toAuditValues(dto),
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "asset-categories": {
        const parsed = createSchemas["asset-categories"].safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data kategori tidak valid");
        const code = normalizeCode(parsed.data.code);
        const duplicate = await prisma.assetCategory.findFirst({
          where: { categoryCode: { equals: code, mode: "insensitive" } },
          select: { id: true },
        });
        if (duplicate) return fail("DUPLICATE", "Kode kategori sudah digunakan");
        return await prisma.$transaction(async (tx) => {
          const row = await tx.assetCategory.create({
            data: {
              categoryCode: code,
              categoryName: normalizeName(parsed.data.name),
              description: normalizeText(parsed.data.description),
            },
          });
          const dto = ENTITY_CONFIGS["asset-categories"].toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_CREATE",
              module: "master_data",
              entityType: slug,
              entityId: row.id,
              newValues: toAuditValues(dto),
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "equipment-types": {
        const parsed = createSchemas["equipment-types"].safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data tipe peralatan tidak valid");
        const code = normalizeCode(parsed.data.code);
        const duplicate = await prisma.equipmentType.findFirst({
          where: { equipmentTypeCode: { equals: code, mode: "insensitive" } },
          select: { id: true },
        });
        if (duplicate) return fail("DUPLICATE", "Kode tipe peralatan sudah digunakan");
        return await prisma.$transaction(async (tx) => {
          const row = await tx.equipmentType.create({
            data: {
              equipmentTypeCode: code,
              equipmentTypeName: normalizeName(parsed.data.name),
              equipmentFamily: normalizeText(parsed.data.equipmentFamily),
              description: normalizeText(parsed.data.description),
            },
          });
          const dto = ENTITY_CONFIGS["equipment-types"].toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_CREATE",
              module: "master_data",
              entityType: slug,
              entityId: row.id,
              newValues: toAuditValues(dto),
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "divisions": {
        const parsed = createSchemas.divisions.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data divisi tidak valid");
        const code = normalizeCode(parsed.data.code);
        const duplicate = await prisma.division.findFirst({
          where: { divisionCode: { equals: code, mode: "insensitive" } },
          select: { id: true },
        });
        if (duplicate) return fail("DUPLICATE", "Kode divisi sudah digunakan");
        return await prisma.$transaction(async (tx) => {
          const row = await tx.division.create({
            data: {
              divisionCode: code,
              divisionName: normalizeName(parsed.data.name),
              description: normalizeText(parsed.data.description),
            },
          });
          const dto = ENTITY_CONFIGS.divisions.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_CREATE",
              module: "master_data",
              entityType: slug,
              entityId: row.id,
              newValues: toAuditValues(dto),
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
    }
  } catch (error) {
    if (isUniqueError(error)) return fail("DUPLICATE", "Kode sudah digunakan");
    throw error;
  }
}

class StaleWriteError extends Error {}

export async function updateMasterData(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  id: number,
  input: unknown,
  meta?: Meta,
): Promise<MasterResult<MasterDto>> {
  if (!hasPermission(ctx, "master_data.update")) return fail("FORBIDDEN");
  const metaValues = metaFields(meta);

  try {
    switch (slug) {
      case "buildings": {
        const parsed = updateSchemas.buildings.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data gedung tidak valid");
        const existing = await prisma.building.findUnique({ where: { id } });
        if (!existing) return fail("NOT_FOUND");
        if (!canReadBuilding(ctx, existing.id)) return fail("NOT_FOUND");
        if (parseDate(parsed.data.updatedAt).getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Data sudah berubah, muat ulang");
        }
        const data: Prisma.BuildingUpdateManyMutationInput = {};
        if (parsed.data.code !== undefined) {
          const code = normalizeCode(parsed.data.code);
          if (code !== existing.buildingCode) {
            const usage = await ENTITY_CONFIGS.buildings.usage(prisma, id);
            if (usage.children + usage.totalAssets > 0) {
              return fail("IN_USE", "Kode sudah dipakai record lain", usage);
            }
            const duplicate = await prisma.building.findFirst({
              where: {
                id: { not: id },
                buildingCode: { equals: code, mode: "insensitive" },
              },
              select: { id: true },
            });
            if (duplicate) return fail("DUPLICATE", "Kode gedung sudah digunakan");
          }
          data.buildingCode = code;
        }
        if (parsed.data.name !== undefined) data.buildingName = normalizeName(parsed.data.name);
        if (parsed.data.description !== undefined) {
          data.description = normalizeText(parsed.data.description);
        }
        const oldDto = ENTITY_CONFIGS.buildings.toDto(existing);
        return await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length > 0) {
            const updated = await tx.building.updateMany({
              where: { id, updatedAt: existing.updatedAt },
              data,
            });
            if (updated.count === 0) throw new StaleWriteError();
          }
          const row = await tx.building.findUniqueOrThrow({ where: { id } });
          const dto = ENTITY_CONFIGS.buildings.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_UPDATE",
              module: "master_data",
              entityType: slug,
              entityId: id,
              oldValues: toAuditValues(oldDto),
              newValues: toAuditValues(dto),
              reason: parsed.data.reason ?? null,
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "floors": {
        const parsed = updateSchemas.floors.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data lantai tidak valid");
        const existing = await prisma.floor.findUnique({
          where: { id },
          include: buildingInclude,
        });
        if (!existing) return fail("NOT_FOUND");
        if (!canReadBuilding(ctx, existing.buildingId)) return fail("NOT_FOUND");
        if (parseDate(parsed.data.updatedAt).getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Data sudah berubah, muat ulang");
        }
        const data: Prisma.FloorUpdateManyMutationInput = {};
        if (parsed.data.code !== undefined) {
          const code = normalizeCode(parsed.data.code);
          if (code !== existing.floorCode) {
            const usage = await ENTITY_CONFIGS.floors.usage(prisma, id);
            if (usage.children + usage.totalAssets > 0) {
              return fail("IN_USE", "Kode sudah dipakai record lain", usage);
            }
            const duplicate = await prisma.floor.findFirst({
              where: {
                id: { not: id },
                buildingId: existing.buildingId,
                floorCode: { equals: code, mode: "insensitive" },
              },
              select: { id: true },
            });
            if (duplicate) return fail("DUPLICATE", "Kode lantai sudah digunakan di gedung ini");
          }
          data.floorCode = code;
        }
        if (parsed.data.name !== undefined) data.floorName = normalizeName(parsed.data.name);
        if (parsed.data.floorOrder !== undefined) data.floorOrder = parsed.data.floorOrder;
        const oldDto = ENTITY_CONFIGS.floors.toDto(existing);
        return await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length > 0) {
            const updated = await tx.floor.updateMany({
              where: { id, updatedAt: existing.updatedAt },
              data,
            });
            if (updated.count === 0) throw new StaleWriteError();
          }
          const row = await tx.floor.findUniqueOrThrow({
            where: { id },
            include: buildingInclude,
          });
          const dto = ENTITY_CONFIGS.floors.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_UPDATE",
              module: "master_data",
              entityType: slug,
              entityId: id,
              oldValues: toAuditValues(oldDto),
              newValues: toAuditValues(dto),
              reason: parsed.data.reason ?? null,
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "rooms": {
        const parsed = updateSchemas.rooms.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data ruang tidak valid");
        const existing = await prisma.room.findUnique({
          where: { id },
          include: roomInclude,
        });
        if (!existing) return fail("NOT_FOUND");
        if (!canReadBuilding(ctx, existing.floor.buildingId)) return fail("NOT_FOUND");
        if (parseDate(parsed.data.updatedAt).getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Data sudah berubah, muat ulang");
        }
        const data: Prisma.RoomUpdateManyMutationInput = {};
        if (parsed.data.code !== undefined) {
          const code = parsed.data.code ? normalizeCode(parsed.data.code) : null;
          if (code !== existing.roomCode) {
            const usage = await ENTITY_CONFIGS.rooms.usage(prisma, id);
            if (usage.totalAssets > 0) {
              return fail("IN_USE", "Kode sudah dipakai record lain", usage);
            }
          }
          data.roomCode = code;
        }
        if (parsed.data.name !== undefined) {
          const name = normalizeName(parsed.data.name);
          if (name !== existing.roomName) {
            const duplicate = await prisma.room.findFirst({
              where: {
                id: { not: id },
                floorId: existing.floorId,
                roomName: { equals: name, mode: "insensitive" },
              },
              select: { id: true },
            });
            if (duplicate) return fail("DUPLICATE", "Nama ruang sudah digunakan di lantai ini");
          }
          data.roomName = name;
        }
        if (parsed.data.roomType !== undefined) {
          data.roomType = normalizeText(parsed.data.roomType);
        }
        if (parsed.data.description !== undefined) {
          data.description = normalizeText(parsed.data.description);
        }
        const oldDto = ENTITY_CONFIGS.rooms.toDto(existing);
        return await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length > 0) {
            const updated = await tx.room.updateMany({
              where: { id, updatedAt: existing.updatedAt },
              data,
            });
            if (updated.count === 0) throw new StaleWriteError();
          }
          const row = await tx.room.findUniqueOrThrow({
            where: { id },
            include: roomInclude,
          });
          const dto = ENTITY_CONFIGS.rooms.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_UPDATE",
              module: "master_data",
              entityType: slug,
              entityId: id,
              oldValues: toAuditValues(oldDto),
              newValues: toAuditValues(dto),
              reason: parsed.data.reason ?? null,
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "asset-categories": {
        const parsed = updateSchemas["asset-categories"].safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data kategori tidak valid");
        const existing = await prisma.assetCategory.findUnique({ where: { id } });
        if (!existing) return fail("NOT_FOUND");
        if (parseDate(parsed.data.updatedAt).getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Data sudah berubah, muat ulang");
        }
        const data: Prisma.AssetCategoryUpdateManyMutationInput = {};
        if (parsed.data.code !== undefined) {
          const code = normalizeCode(parsed.data.code);
          if (code !== existing.categoryCode) {
            const usage = await ENTITY_CONFIGS["asset-categories"].usage(prisma, id);
            if (usage.totalAssets > 0) {
              return fail("IN_USE", "Kode sudah dipakai record lain", usage);
            }
            const duplicate = await prisma.assetCategory.findFirst({
              where: {
                id: { not: id },
                categoryCode: { equals: code, mode: "insensitive" },
              },
              select: { id: true },
            });
            if (duplicate) return fail("DUPLICATE", "Kode kategori sudah digunakan");
          }
          data.categoryCode = code;
        }
        if (parsed.data.name !== undefined) data.categoryName = normalizeName(parsed.data.name);
        if (parsed.data.description !== undefined) {
          data.description = normalizeText(parsed.data.description);
        }
        const oldDto = ENTITY_CONFIGS["asset-categories"].toDto(existing);
        return await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length > 0) {
            const updated = await tx.assetCategory.updateMany({
              where: { id, updatedAt: existing.updatedAt },
              data,
            });
            if (updated.count === 0) throw new StaleWriteError();
          }
          const row = await tx.assetCategory.findUniqueOrThrow({ where: { id } });
          const dto = ENTITY_CONFIGS["asset-categories"].toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_UPDATE",
              module: "master_data",
              entityType: slug,
              entityId: id,
              oldValues: toAuditValues(oldDto),
              newValues: toAuditValues(dto),
              reason: parsed.data.reason ?? null,
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "equipment-types": {
        const parsed = updateSchemas["equipment-types"].safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data tipe peralatan tidak valid");
        const existing = await prisma.equipmentType.findUnique({ where: { id } });
        if (!existing) return fail("NOT_FOUND");
        if (parseDate(parsed.data.updatedAt).getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Data sudah berubah, muat ulang");
        }
        const data: Prisma.EquipmentTypeUpdateManyMutationInput = {};
        if (parsed.data.code !== undefined) {
          const code = normalizeCode(parsed.data.code);
          if (code !== existing.equipmentTypeCode) {
            const usage = await ENTITY_CONFIGS["equipment-types"].usage(prisma, id);
            if (usage.totalAssets > 0) {
              return fail("IN_USE", "Kode sudah dipakai record lain", usage);
            }
            const duplicate = await prisma.equipmentType.findFirst({
              where: {
                id: { not: id },
                equipmentTypeCode: { equals: code, mode: "insensitive" },
              },
              select: { id: true },
            });
            if (duplicate) return fail("DUPLICATE", "Kode tipe peralatan sudah digunakan");
          }
          data.equipmentTypeCode = code;
        }
        if (parsed.data.name !== undefined) {
          data.equipmentTypeName = normalizeName(parsed.data.name);
        }
        if (parsed.data.equipmentFamily !== undefined) {
          data.equipmentFamily = normalizeText(parsed.data.equipmentFamily);
        }
        if (parsed.data.description !== undefined) {
          data.description = normalizeText(parsed.data.description);
        }
        const oldDto = ENTITY_CONFIGS["equipment-types"].toDto(existing);
        return await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length > 0) {
            const updated = await tx.equipmentType.updateMany({
              where: { id, updatedAt: existing.updatedAt },
              data,
            });
            if (updated.count === 0) throw new StaleWriteError();
          }
          const row = await tx.equipmentType.findUniqueOrThrow({ where: { id } });
          const dto = ENTITY_CONFIGS["equipment-types"].toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_UPDATE",
              module: "master_data",
              entityType: slug,
              entityId: id,
              oldValues: toAuditValues(oldDto),
              newValues: toAuditValues(dto),
              reason: parsed.data.reason ?? null,
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
      case "divisions": {
        const parsed = updateSchemas.divisions.safeParse(input);
        if (!parsed.success) return fail("INVALID_INPUT", "Data divisi tidak valid");
        const existing = await prisma.division.findUnique({ where: { id } });
        if (!existing) return fail("NOT_FOUND");
        if (parseDate(parsed.data.updatedAt).getTime() !== existing.updatedAt.getTime()) {
          return fail("STALE", "Data sudah berubah, muat ulang");
        }
        const data: Prisma.DivisionUpdateManyMutationInput = {};
        if (parsed.data.code !== undefined) {
          const code = normalizeCode(parsed.data.code);
          if (code !== existing.divisionCode) {
            const usage = await ENTITY_CONFIGS.divisions.usage(prisma, id);
            if (usage.totalAssets > 0) {
              return fail("IN_USE", "Kode sudah dipakai record lain", usage);
            }
            const duplicate = await prisma.division.findFirst({
              where: {
                id: { not: id },
                divisionCode: { equals: code, mode: "insensitive" },
              },
              select: { id: true },
            });
            if (duplicate) return fail("DUPLICATE", "Kode divisi sudah digunakan");
          }
          data.divisionCode = code;
        }
        if (parsed.data.name !== undefined) data.divisionName = normalizeName(parsed.data.name);
        if (parsed.data.description !== undefined) {
          data.description = normalizeText(parsed.data.description);
        }
        const oldDto = ENTITY_CONFIGS.divisions.toDto(existing);
        return await prisma.$transaction(async (tx) => {
          if (Object.keys(data).length > 0) {
            const updated = await tx.division.updateMany({
              where: { id, updatedAt: existing.updatedAt },
              data,
            });
            if (updated.count === 0) throw new StaleWriteError();
          }
          const row = await tx.division.findUniqueOrThrow({ where: { id } });
          const dto = ENTITY_CONFIGS.divisions.toDto(row);
          await recordAudit(
            {
              actorUserId: ctx.userId,
              action: "MASTER_UPDATE",
              module: "master_data",
              entityType: slug,
              entityId: id,
              oldValues: toAuditValues(oldDto),
              newValues: toAuditValues(dto),
              reason: parsed.data.reason ?? null,
              ...metaValues,
            },
            tx,
          );
          return { ok: true as const, data: dto };
        });
      }
    }
  } catch (error) {
    if (error instanceof StaleWriteError) {
      return fail("STALE", "Data sudah berubah, muat ulang");
    }
    if (isUniqueError(error)) return fail("DUPLICATE", "Kode sudah digunakan");
    throw error;
  }
}

type StatusOutcome =
  | { kind: "ok"; dto: MasterDto; usage: MasterUsage }
  | { kind: "error"; code: MasterErrorCode; message?: string; details?: Record<string, unknown> };

export async function setMasterDataStatus(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  id: number,
  input: unknown,
  meta?: Meta,
): Promise<MasterResult<MasterDto>> {
  if (!hasPermission(ctx, "master_data.deactivate")) return fail("FORBIDDEN");
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return fail("INVALID_INPUT", "Status tidak valid");
  const metaValues = metaFields(meta);
  const target = parsed.data.isActive;

  const outcome = await runSerializable<StatusOutcome>(async (tx) => {
    switch (slug) {
      case "buildings": {
        const existing = await tx.building.findUnique({ where: { id } });
        if (!existing) return { kind: "error", code: "NOT_FOUND" };
        if (!canReadBuilding(ctx, existing.id)) return { kind: "error", code: "NOT_FOUND" };
        const usage = await ENTITY_CONFIGS.buildings.usage(tx, id);
        if (existing.status === target) {
          return { kind: "ok", dto: ENTITY_CONFIGS.buildings.toDto(existing), usage };
        }
        if (!target && usage.activeAssets > 0) {
          return {
            kind: "error",
            code: "IN_USE",
            message: "Gedung masih memiliki aset aktif",
            details: usage,
          };
        }
        const updated = await tx.building.updateMany({
          where: { id, status: !target },
          data: { status: target },
        });
        if (updated.count === 0) return { kind: "error", code: "STALE" };
        const row = await tx.building.findUniqueOrThrow({ where: { id } });
        const dto = ENTITY_CONFIGS.buildings.toDto(row);
        await recordAudit(
          {
            actorUserId: ctx.userId,
            action: target ? "MASTER_ACTIVATE" : "MASTER_DEACTIVATE",
            module: "master_data",
            entityType: slug,
            entityId: id,
            oldValues: { isActive: existing.status },
            newValues: { isActive: target, usage },
            reason: parsed.data.reason ?? null,
            ...metaValues,
          },
          tx,
        );
        return { kind: "ok", dto, usage };
      }
      case "floors": {
        const existing = await tx.floor.findUnique({
          where: { id },
          include: buildingInclude,
        });
        if (!existing) return { kind: "error", code: "NOT_FOUND" };
        if (!canReadBuilding(ctx, existing.buildingId)) return { kind: "error", code: "NOT_FOUND" };
        const usage = await ENTITY_CONFIGS.floors.usage(tx, id);
        if (existing.status === target) {
          return { kind: "ok", dto: ENTITY_CONFIGS.floors.toDto(existing), usage };
        }
        if (target && !existing.building.status) {
          return { kind: "error", code: "PARENT_INACTIVE", message: "Gedung induk nonaktif" };
        }
        if (!target && usage.activeAssets > 0) {
          return {
            kind: "error",
            code: "IN_USE",
            message: "Lantai masih memiliki aset aktif",
            details: usage,
          };
        }
        const updated = await tx.floor.updateMany({
          where: { id, status: !target },
          data: { status: target },
        });
        if (updated.count === 0) return { kind: "error", code: "STALE" };
        const row = await tx.floor.findUniqueOrThrow({
          where: { id },
          include: buildingInclude,
        });
        const dto = ENTITY_CONFIGS.floors.toDto(row);
        await recordAudit(
          {
            actorUserId: ctx.userId,
            action: target ? "MASTER_ACTIVATE" : "MASTER_DEACTIVATE",
            module: "master_data",
            entityType: slug,
            entityId: id,
            oldValues: { isActive: existing.status },
            newValues: { isActive: target, usage },
            reason: parsed.data.reason ?? null,
            ...metaValues,
          },
          tx,
        );
        return { kind: "ok", dto, usage };
      }
      case "rooms": {
        const existing = await tx.room.findUnique({
          where: { id },
          include: roomInclude,
        });
        if (!existing) return { kind: "error", code: "NOT_FOUND" };
        if (!canReadBuilding(ctx, existing.floor.buildingId)) return { kind: "error", code: "NOT_FOUND" };
        const usage = await ENTITY_CONFIGS.rooms.usage(tx, id);
        if (existing.status === target) {
          return { kind: "ok", dto: ENTITY_CONFIGS.rooms.toDto(existing), usage };
        }
        if (target && (!existing.floor.status || !existing.floor.building.status)) {
          return { kind: "error", code: "PARENT_INACTIVE", message: "Lantai atau gedung induk nonaktif" };
        }
        if (!target && usage.activeAssets > 0) {
          return {
            kind: "error",
            code: "IN_USE",
            message: "Ruang masih memiliki aset aktif",
            details: usage,
          };
        }
        const updated = await tx.room.updateMany({
          where: { id, status: !target },
          data: { status: target },
        });
        if (updated.count === 0) return { kind: "error", code: "STALE" };
        const row = await tx.room.findUniqueOrThrow({
          where: { id },
          include: roomInclude,
        });
        const dto = ENTITY_CONFIGS.rooms.toDto(row);
        await recordAudit(
          {
            actorUserId: ctx.userId,
            action: target ? "MASTER_ACTIVATE" : "MASTER_DEACTIVATE",
            module: "master_data",
            entityType: slug,
            entityId: id,
            oldValues: { isActive: existing.status },
            newValues: { isActive: target, usage },
            reason: parsed.data.reason ?? null,
            ...metaValues,
          },
          tx,
        );
        return { kind: "ok", dto, usage };
      }
      case "asset-categories": {
        const existing = await tx.assetCategory.findUnique({ where: { id } });
        if (!existing) return { kind: "error", code: "NOT_FOUND" };
        const usage = await ENTITY_CONFIGS["asset-categories"].usage(tx, id);
        if (existing.isActive === target) {
          return { kind: "ok", dto: ENTITY_CONFIGS["asset-categories"].toDto(existing), usage };
        }
        if (!target && usage.activeAssets > 0 && !parsed.data.confirm) {
          return {
            kind: "error",
            code: "CONFIRM_REQUIRED",
            message: "Kategori masih dipakai aset aktif",
            details: usage,
          };
        }
        const updated = await tx.assetCategory.updateMany({
          where: { id, isActive: !target },
          data: { isActive: target },
        });
        if (updated.count === 0) return { kind: "error", code: "STALE" };
        const row = await tx.assetCategory.findUniqueOrThrow({ where: { id } });
        const dto = ENTITY_CONFIGS["asset-categories"].toDto(row);
        await recordAudit(
          {
            actorUserId: ctx.userId,
            action: target ? "MASTER_ACTIVATE" : "MASTER_DEACTIVATE",
            module: "master_data",
            entityType: slug,
            entityId: id,
            oldValues: { isActive: existing.isActive },
            newValues: { isActive: target, usage },
            reason: parsed.data.reason ?? null,
            ...metaValues,
          },
          tx,
        );
        return { kind: "ok", dto, usage };
      }
      case "equipment-types": {
        const existing = await tx.equipmentType.findUnique({ where: { id } });
        if (!existing) return { kind: "error", code: "NOT_FOUND" };
        const usage = await ENTITY_CONFIGS["equipment-types"].usage(tx, id);
        if (existing.isActive === target) {
          return { kind: "ok", dto: ENTITY_CONFIGS["equipment-types"].toDto(existing), usage };
        }
        if (!target && usage.activeAssets > 0 && !parsed.data.confirm) {
          return {
            kind: "error",
            code: "CONFIRM_REQUIRED",
            message: "Tipe peralatan masih dipakai aset aktif",
            details: usage,
          };
        }
        const updated = await tx.equipmentType.updateMany({
          where: { id, isActive: !target },
          data: { isActive: target },
        });
        if (updated.count === 0) return { kind: "error", code: "STALE" };
        const row = await tx.equipmentType.findUniqueOrThrow({ where: { id } });
        const dto = ENTITY_CONFIGS["equipment-types"].toDto(row);
        await recordAudit(
          {
            actorUserId: ctx.userId,
            action: target ? "MASTER_ACTIVATE" : "MASTER_DEACTIVATE",
            module: "master_data",
            entityType: slug,
            entityId: id,
            oldValues: { isActive: existing.isActive },
            newValues: { isActive: target, usage },
            reason: parsed.data.reason ?? null,
            ...metaValues,
          },
          tx,
        );
        return { kind: "ok", dto, usage };
      }
      case "divisions": {
        const existing = await tx.division.findUnique({ where: { id } });
        if (!existing) return { kind: "error", code: "NOT_FOUND" };
        const usage = await ENTITY_CONFIGS.divisions.usage(tx, id);
        if (existing.isActive === target) {
          return { kind: "ok", dto: ENTITY_CONFIGS.divisions.toDto(existing), usage };
        }
        if (!target && usage.activeAssets > 0 && !parsed.data.confirm) {
          return {
            kind: "error",
            code: "CONFIRM_REQUIRED",
            message: "Divisi masih dipakai aset aktif",
            details: usage,
          };
        }
        const updated = await tx.division.updateMany({
          where: { id, isActive: !target },
          data: { isActive: target },
        });
        if (updated.count === 0) return { kind: "error", code: "STALE" };
        const row = await tx.division.findUniqueOrThrow({ where: { id } });
        const dto = ENTITY_CONFIGS.divisions.toDto(row);
        await recordAudit(
          {
            actorUserId: ctx.userId,
            action: target ? "MASTER_ACTIVATE" : "MASTER_DEACTIVATE",
            module: "master_data",
            entityType: slug,
            entityId: id,
            oldValues: { isActive: existing.isActive },
            newValues: { isActive: target, usage },
            reason: parsed.data.reason ?? null,
            ...metaValues,
          },
          tx,
        );
        return { kind: "ok", dto, usage };
      }
    }
  });

  if (outcome === null) return fail("CONFLICT", "Konflik data, coba lagi");
  if (outcome.kind === "error") {
    return fail(outcome.code, outcome.message, outcome.details);
  }
  return { ok: true, data: outcome.dto };
}

export async function lookupMasterData(
  ctx: AuthContext,
  slug: MasterEntitySlug,
  options: { parentId?: number; includeId?: number } = {},
): Promise<MasterResult<MasterLookupRow[]>> {
  const parentId = options.parentId;
  if (parentId !== undefined) {
    if (slug === "floors") {
      const parent = await prisma.building.findUnique({
        where: { id: parentId },
        select: { id: true },
      });
      if (!parent || !canReadBuilding(ctx, parent.id)) return fail("NOT_FOUND");
    } else if (slug === "rooms") {
      const parent = await prisma.floor.findUnique({
        where: { id: parentId },
        select: { buildingId: true },
      });
      if (!parent || !canReadBuilding(ctx, parent.buildingId)) {
        return fail("NOT_FOUND");
      }
    }
  }

  const toLookup = (row: {
    id: number;
    code: string | null;
    name: string;
    parentId: number | null;
  }): MasterLookupRow => row;

  let rows: MasterLookupRow[] = [];
  switch (slug) {
    case "buildings": {
      const found = await prisma.building.findMany({
        where: {
          status: true,
          ...(ctx.globalBuildingScope ? {} : { id: { in: ctx.buildingIds } }),
        },
        orderBy: { buildingCode: "asc" },
      });
      rows = found.map((row) =>
        toLookup({
          id: row.id,
          code: row.buildingCode,
          name: row.buildingName,
          parentId: null,
        }),
      );
      break;
    }
    case "floors": {
      const found = await prisma.floor.findMany({
        where: {
          status: true,
          building: {
            status: true,
            ...(ctx.globalBuildingScope ? {} : { id: { in: ctx.buildingIds } }),
          },
          ...(parentId !== undefined ? { buildingId: parentId } : {}),
        },
        orderBy: [{ floorOrder: "asc" }, { floorCode: "asc" }],
      });
      rows = found.map((row) =>
        toLookup({
          id: row.id,
          code: row.floorCode,
          name: row.floorName,
          parentId: row.buildingId,
        }),
      );
      break;
    }
    case "rooms": {
      const found = await prisma.room.findMany({
        where: {
          status: true,
          floor: {
            status: true,
            building: {
              status: true,
              ...(ctx.globalBuildingScope
                ? {}
                : { id: { in: ctx.buildingIds } }),
            },
            ...(parentId !== undefined ? { id: parentId } : {}),
          },
        },
        orderBy: [{ roomName: "asc" }],
      });
      rows = found.map((row) =>
        toLookup({
          id: row.id,
          code: row.roomCode,
          name: row.roomName,
          parentId: row.floorId,
        }),
      );
      break;
    }
    case "asset-categories": {
      const found = await prisma.assetCategory.findMany({
        where: { isActive: true },
        orderBy: { categoryCode: "asc" },
      });
      rows = found.map((row) =>
        toLookup({
          id: row.id,
          code: row.categoryCode,
          name: row.categoryName,
          parentId: null,
        }),
      );
      break;
    }
    case "equipment-types": {
      const found = await prisma.equipmentType.findMany({
        where: { isActive: true },
        orderBy: { equipmentTypeCode: "asc" },
      });
      rows = found.map((row) =>
        toLookup({
          id: row.id,
          code: row.equipmentTypeCode,
          name: row.equipmentTypeName,
          parentId: null,
        }),
      );
      break;
    }
    case "divisions": {
      const found = await prisma.division.findMany({
        where: { isActive: true },
        orderBy: { divisionCode: "asc" },
      });
      rows = found.map((row) =>
        toLookup({
          id: row.id,
          code: row.divisionCode,
          name: row.divisionName,
          parentId: null,
        }),
      );
      break;
    }
  }

  if (options.includeId !== undefined) {
    let included: MasterLookupRow | null = null;
    switch (slug) {
      case "buildings": {
        const row = await prisma.building.findUnique({
          where: { id: options.includeId },
        });
        if (row && canReadBuilding(ctx, row.id)) {
          included = {
            id: row.id,
            code: row.buildingCode,
            name: row.buildingName,
            parentId: null,
          };
        }
        break;
      }
      case "floors": {
        const row = await prisma.floor.findUnique({
          where: { id: options.includeId },
        });
        if (row && canReadBuilding(ctx, row.buildingId)) {
          included = {
            id: row.id,
            code: row.floorCode,
            name: row.floorName,
            parentId: row.buildingId,
          };
        }
        break;
      }
      case "rooms": {
        const row = await prisma.room.findUnique({
          where: { id: options.includeId },
          include: roomInclude,
        });
        if (row && canReadBuilding(ctx, row.floor.buildingId)) {
          included = {
            id: row.id,
            code: row.roomCode,
            name: row.roomName,
            parentId: row.floorId,
          };
        }
        break;
      }
      case "asset-categories": {
        const row = await prisma.assetCategory.findUnique({
          where: { id: options.includeId },
        });
        if (row) {
          included = {
            id: row.id,
            code: row.categoryCode,
            name: row.categoryName,
            parentId: null,
          };
        }
        break;
      }
      case "equipment-types": {
        const row = await prisma.equipmentType.findUnique({
          where: { id: options.includeId },
        });
        if (row) {
          included = {
            id: row.id,
            code: row.equipmentTypeCode,
            name: row.equipmentTypeName,
            parentId: null,
          };
        }
        break;
      }
      case "divisions": {
        const row = await prisma.division.findUnique({
          where: { id: options.includeId },
        });
        if (row) {
          included = {
            id: row.id,
            code: row.divisionCode,
            name: row.divisionName,
            parentId: null,
          };
        }
        break;
      }
    }
    if (!included) return fail("NOT_FOUND");
    rows = [included, ...rows.filter((row) => row.id !== included.id)];
  }

  return { ok: true, data: rows };
}

export { parseMasterListQuery };
export type { MasterListQuery };
