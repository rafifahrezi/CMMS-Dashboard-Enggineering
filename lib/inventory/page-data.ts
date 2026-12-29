import { prisma } from "@/lib/prisma";
import { inventoryBuildingScope } from "@/lib/inventory/scope";
import type { AuthContext } from "@/lib/types/auth";

export type InventoryBuildingOption = { id: number; code: string; name: string };
export type InventoryPartOption = {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  minStock: number;
  isActive: boolean;
};
export type InventoryEquipmentTypeOption = { id: number; code: string; name: string };

export async function getInventoryBuildings(
  auth: AuthContext,
): Promise<InventoryBuildingOption[]> {
  const rows = await prisma.building.findMany({
    where: { id: inventoryBuildingScope(auth) },
    select: { id: true, buildingCode: true, buildingName: true },
    orderBy: { buildingCode: "asc" },
  });
  return rows.map((row) => ({ id: row.id, code: row.buildingCode, name: row.buildingName }));
}

export async function getInventoryParts(activeOnly = true): Promise<InventoryPartOption[]> {
  const rows = await prisma.sparePart.findMany({
    where: activeOnly ? { isActive: true } : {},
    select: { id: true, code: true, name: true, unit: true, category: true, minStock: true, isActive: true },
    orderBy: { code: "asc" },
    take: 1000,
  });
  return rows;
}

export async function getInventoryEquipmentTypes(): Promise<InventoryEquipmentTypeOption[]> {
  const rows = await prisma.equipmentType.findMany({
    select: { id: true, equipmentTypeCode: true, equipmentTypeName: true },
    orderBy: { equipmentTypeCode: "asc" },
  });
  return rows.map((row) => ({
    id: row.id,
    code: row.equipmentTypeCode,
    name: row.equipmentTypeName,
  }));
}
