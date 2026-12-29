import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import buildings from "./seed-data/buildings.json";
import categories from "./seed-data/categories.json";
import divisions from "./seed-data/divisions.json";
import equipmentTypes from "./seed-data/equipment-types.json";
import floors from "./seed-data/floors.json";
import rooms from "./seed-data/rooms.json";
import assets from "./seed-data/assets.json";
import { seedAuth } from "./seed-auth";

const adapter = new PrismaPg({
  connectionString: process.env.DIRECT_URL!,
});

const prisma = new PrismaClient({
  adapter,
});

function key(...parts: string[]) {
  return parts.join("\u0000");
}

async function main() {
  console.log("=== CMMS MASTER DATA SEED ===");

  // 1. Buildings
  for (const item of buildings) {
    await prisma.building.upsert({
      where: { buildingCode: item.buildingCode },
      update: {
        buildingName: item.buildingName,
        description: item.description,
      },
      create: {
        buildingCode: item.buildingCode,
        buildingName: item.buildingName,
        description: item.description,
      },
    });
  }
  console.log(`Buildings: ${buildings.length}`);

  // 2. Asset Categories
  for (const item of categories) {
    await prisma.assetCategory.upsert({
      where: { categoryCode: item.categoryCode },
      update: {
        categoryName: item.categoryName,
      },
      create: {
        categoryCode: item.categoryCode,
        categoryName: item.categoryName,
      },
    });
  }
  console.log(`Asset Categories: ${categories.length}`);

  // 3. Divisions
  for (const item of divisions) {
    await prisma.division.upsert({
      where: { divisionCode: item.divisionCode },
      update: {
        divisionName: item.divisionName,
      },
      create: {
        divisionCode: item.divisionCode,
        divisionName: item.divisionName,
      },
    });
  }
  console.log(`Divisions: ${divisions.length}`);

  // 4. Equipment Types
  for (const item of equipmentTypes) {
    await prisma.equipmentType.upsert({
      where: { equipmentTypeCode: item.equipmentTypeCode },
      update: {
        equipmentTypeName: item.equipmentTypeName,
        equipmentFamily: item.equipmentFamily,
      },
      create: {
        equipmentTypeCode: item.equipmentTypeCode,
        equipmentTypeName: item.equipmentTypeName,
        equipmentFamily: item.equipmentFamily,
      },
    });
  }
  console.log(`Equipment Types: ${equipmentTypes.length}`);

  const [buildingRows, floorRows] = await Promise.all([
    prisma.building.findMany({
      select: { id: true, buildingCode: true },
    }),
    prisma.floor.findMany({
      select: { id: true, buildingId: true, floorCode: true },
    }),
  ]);
  const buildingIdByCode = new Map(
    buildingRows.map((row) => [row.buildingCode, row.id]),
  );
  const buildingCodeById = new Map(
    buildingRows.map((row) => [row.id, row.buildingCode]),
  );

  // 5. Floors
  for (const item of floors) {
    const buildingId = buildingIdByCode.get(item.buildingCode);
    if (!buildingId) {
      throw new Error(`Building tidak ditemukan: ${item.buildingCode}`);
    }

    await prisma.floor.upsert({
      where: {
        buildingId_floorCode: {
          buildingId,
          floorCode: item.floorCode,
        },
      },
      update: {
        floorName: item.floorName,
        legacyFloorId: item.legacyFloorId,
        floorOrder: item.floorOrder,
      },
      create: {
        buildingId,
        floorCode: item.floorCode,
        floorName: item.floorName,
        legacyFloorId: item.legacyFloorId,
        floorOrder: item.floorOrder,
      },
    });
  }
  console.log(`Floors: ${floors.length}`);

  const floorIdByBuildingFloor = new Map(
    floorRows.map((row) => [
      key(buildingCodeById.get(row.buildingId) ?? "", row.floorCode),
      row.id,
    ]),
  );
  for (const item of floors) {
    const buildingId = buildingIdByCode.get(item.buildingCode);
    if (!buildingId) {
      throw new Error(`Building tidak ditemukan: ${item.buildingCode}`);
    }
    const floor = await prisma.floor.findUniqueOrThrow({
      where: {
        buildingId_floorCode: {
          buildingId,
          floorCode: item.floorCode,
        },
      },
      select: { id: true },
    });
    floorIdByBuildingFloor.set(
      key(item.buildingCode, item.floorCode),
      floor.id,
    );
  }

  // 6. Rooms
  for (const item of rooms) {
    const buildingId = buildingIdByCode.get(item.buildingCode);
    if (!buildingId) {
      throw new Error(`Building tidak ditemukan: ${item.buildingCode}`);
    }
    const floorId = floorIdByBuildingFloor.get(
      key(item.buildingCode, item.floorCode),
    );
    if (!floorId) {
      throw new Error(
        `Floor tidak ditemukan: ${item.buildingCode}/${item.floorCode}`,
      );
    }

    await prisma.room.upsert({
      where: {
        floorId_roomName: {
          floorId,
          roomName: item.roomName,
        },
      },
      update: {
        roomCode: item.roomCode,
        roomType: item.roomType,
      },
      create: {
        floorId,
        roomCode: item.roomCode,
        roomName: item.roomName,
        roomType: item.roomType,
      },
    });
  }
  console.log(`Rooms: ${rooms.length}`);

  const [
    categoryRows,
    divisionRows,
    equipmentTypeRows,
    roomRows,
  ] = await Promise.all([
    prisma.assetCategory.findMany({
      select: { id: true, categoryCode: true },
    }),
    prisma.division.findMany({
      select: { id: true, divisionCode: true },
    }),
    prisma.equipmentType.findMany({
      select: { id: true, equipmentTypeCode: true },
    }),
    prisma.room.findMany({
      select: {
        id: true,
        roomName: true,
        floor: {
          select: {
            floorCode: true,
            building: { select: { buildingCode: true } },
          },
        },
      },
    }),
  ]);
  const categoryIdByCode = new Map(
    categoryRows.map((row) => [row.categoryCode, row.id]),
  );
  const divisionIdByCode = new Map(
    divisionRows.map((row) => [row.divisionCode, row.id]),
  );
  const equipmentTypeIdByCode = new Map(
    equipmentTypeRows.map((row) => [row.equipmentTypeCode, row.id]),
  );
  const roomIdByLocation = new Map(
    roomRows.map((row) => [
      key(
        row.floor.building.buildingCode,
        row.floor.floorCode,
        row.roomName,
      ),
      row.id,
    ]),
  );

  // 7. Assets
  for (const item of assets) {
    const buildingId = buildingIdByCode.get(item.buildingCode);
    if (!buildingId) {
      throw new Error(
        `Asset ${item.assetCode}: building tidak ditemukan (${item.buildingCode})`,
      );
    }
    const floorId = floorIdByBuildingFloor.get(
      key(item.buildingCode, item.floorCode),
    );
    if (!floorId) {
      throw new Error(
        `Asset ${item.assetCode}: floor tidak ditemukan (${item.buildingCode}/${item.floorCode})`,
      );
    }
    const roomId = roomIdByLocation.get(
      key(item.buildingCode, item.floorCode, item.roomName),
    );
    if (!roomId) {
      throw new Error(
        `Asset ${item.assetCode}: room tidak ditemukan (${item.buildingCode}/${item.floorCode}/${item.roomName})`,
      );
    }
    const categoryId = categoryIdByCode.get(item.categoryCode);
    if (!categoryId) {
      throw new Error(
        `Asset ${item.assetCode}: category tidak ditemukan (${item.categoryCode})`,
      );
    }
    const divisionId = divisionIdByCode.get(item.divisionCode);
    if (!divisionId) {
      throw new Error(
        `Asset ${item.assetCode}: division tidak ditemukan (${item.divisionCode})`,
      );
    }
    const equipmentTypeId = equipmentTypeIdByCode.get(
      item.equipmentTypeCode,
    );
    if (!equipmentTypeId) {
      throw new Error(
        `Asset ${item.assetCode}: equipment type tidak ditemukan (${item.equipmentTypeCode})`,
      );
    }

    await prisma.asset.upsert({
      where: { assetCode: item.assetCode },
      update: {
        assetName: item.assetName,
        noAsset: item.noAsset,
        categoryId,
        equipmentTypeId,
        divisionId,
        buildingId,
        floorId,
        roomId,
        description: item.description,
      },
      create: {
        assetCode: item.assetCode,
        assetName: item.assetName,
        noAsset: item.noAsset,
        categoryId,
        equipmentTypeId,
        divisionId,
        buildingId,
        floorId,
        roomId,
        description: item.description,
      },
    });
  }
  console.log(`Assets: ${assets.length}`);

  // 8. Auth & authorization foundation
  await seedAuth(prisma);

  console.log("");
  console.log("=== SEED SELESAI ===");
}

main()
  .catch((error) => {
    console.error("Seed gagal:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    if (process.exitCode) process.exit(1);
  });
