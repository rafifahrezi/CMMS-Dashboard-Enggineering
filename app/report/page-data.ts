import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/types/auth";
import type { ReportFilterOptions } from "@/app/report/report-filters";

export async function getReportOptions(auth: AuthContext): Promise<ReportFilterOptions> {
  const buildingWhere = {
    status: true,
    ...(auth.globalBuildingScope ? {} : { id: { in: auth.buildingIds } }),
  };
  const [buildings, floors, categories, types] = await Promise.all([
    prisma.building.findMany({
      where: buildingWhere,
      orderBy: { buildingCode: "asc" },
      select: { id: true, buildingCode: true, buildingName: true },
    }),
    prisma.floor.findMany({
      where: { status: true, building: buildingWhere },
      orderBy: [{ floorOrder: "asc" }, { floorCode: "asc" }],
      select: { id: true, floorCode: true, floorName: true, buildingId: true },
    }),
    prisma.assetCategory.findMany({
      where: { isActive: true },
      orderBy: { categoryName: "asc" },
      select: { id: true, categoryName: true },
    }),
    prisma.equipmentType.findMany({
      where: { isActive: true },
      orderBy: { equipmentTypeName: "asc" },
      select: { id: true, equipmentTypeName: true },
    }),
  ]);
  return {
    buildings: buildings.map((b) => ({
      id: b.id,
      label: `${b.buildingCode} — ${b.buildingName}`,
    })),
    floors: floors.map((f) => ({
      id: f.id,
      label: `${f.floorCode} — ${f.floorName}`,
      buildingId: f.buildingId,
    })),
    categories: categories.map((c) => ({ id: c.id, label: c.categoryName })),
    types: types.map((t) => ({ id: t.id, label: t.equipmentTypeName })),
  };
}
