import { prisma } from "@/lib/prisma";
import { assetScope } from "@/lib/assets/scope";
import type { AuthContext } from "@/lib/types/auth";
import type {
  ScheduleAssetOption,
  ScheduleTemplateOption,
  TechnicianOption,
} from "@/app/maintenance/schedule-forms";

export async function getScheduleTemplateOptions(): Promise<ScheduleTemplateOption[]> {
  const rows = await prisma.pmTemplate.findMany({
    where: { status: "PUBLISHED", isActive: true },
    select: {
      id: true,
      code: true,
      name: true,
      version: true,
      equipmentTypeId: true,
      priority: true,
      requiresShutdown: true,
      operationalImpact: true,
      equipmentType: { select: { equipmentTypeName: true } },
    },
    orderBy: [{ code: "asc" }, { version: "desc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    version: row.version,
    equipmentTypeId: row.equipmentTypeId,
    equipmentTypeName: row.equipmentType.equipmentTypeName,
    requiresShutdown: row.requiresShutdown,
    operationalImpact: row.operationalImpact,
    priority: row.priority,
  }));
}

export async function getScheduleAssetOptions(actor: AuthContext): Promise<ScheduleAssetOption[]> {
  const rows = await prisma.asset.findMany({
    where: { AND: [assetScope(actor), { status: "ACTIVE" }] },
    select: {
      id: true,
      assetCode: true,
      assetName: true,
      buildingId: true,
      equipmentTypeId: true,
      building: { select: { buildingName: true } },
      equipmentType: { select: { equipmentTypeName: true } },
    },
    orderBy: { assetCode: "asc" },
    take: 1000,
  });
  return rows.map((row) => ({
    id: row.id,
    code: row.assetCode,
    name: row.assetName,
    buildingId: row.buildingId,
    buildingName: row.building.buildingName,
    equipmentTypeId: row.equipmentTypeId,
    equipmentTypeName: row.equipmentType.equipmentTypeName,
  }));
}

export async function getTechnicianOptions(): Promise<TechnicianOption[]> {
  const rows = await prisma.user.findMany({
    where: { isActive: true, role: { code: "TECHNICIAN" } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 500,
  });
  return rows;
}

export async function getEquipmentFamilyOptions(): Promise<string[]> {
  const rows = await prisma.equipmentType.findMany({
    where: { isActive: true, equipmentFamily: { not: null } },
    select: { equipmentFamily: true },
    distinct: ["equipmentFamily"],
    orderBy: { equipmentFamily: "asc" },
  });
  return rows
    .map((row) => row.equipmentFamily)
    .filter((value): value is string => Boolean(value));
}

export async function getEquipmentTypeOptions(): Promise<{ id: number; name: string }[]> {
  const rows = await prisma.equipmentType.findMany({
    where: { isActive: true },
    select: { id: true, equipmentTypeName: true },
    orderBy: { equipmentTypeName: "asc" },
  });
  return rows.map((row) => ({ id: row.id, name: row.equipmentTypeName }));
}
