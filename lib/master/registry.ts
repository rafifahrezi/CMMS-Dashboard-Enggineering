import { countMasterAssetUsage } from "@/lib/assets/service";
import type {
  AssetCategory,
  Building,
  Division,
  EquipmentType,
  Floor,
  Prisma,
  Room,
} from "@/generated/prisma/client";

export const MASTER_ENTITY_SLUGS = [
  "buildings",
  "floors",
  "rooms",
  "asset-categories",
  "equipment-types",
  "divisions",
] as const;

export type MasterEntitySlug = (typeof MASTER_ENTITY_SLUGS)[number];

export type MasterGroup = "location" | "classification";

export type MasterDto = {
  id: number;
  code: string | null;
  name: string;
  isActive: boolean;
  effectiveActive: boolean;
  parentId: number | null;
  parentName: string | null;
  parentCode: string | null;
  description: string | null;
  floorOrder?: number;
  roomType?: string | null;
  equipmentFamily?: string | null;
  buildingId?: number;
  buildingName?: string;
  buildingCode?: string;
  floorId?: number;
  floorName?: string;
  floorCode?: string;
  createdAt: string;
  updatedAt: string;
};

export type MasterUsage = {
  children: number;
  activeAssets: number;
  totalAssets: number;
};

export type MasterDetail = MasterDto & { usage: MasterUsage };

export type MasterRowWithRelations =
  | Building
  | (Floor & {
      building: { buildingCode: string; buildingName: string; status: boolean };
    })
  | (Room & {
      floor: {
        floorCode: string;
        floorName: string;
        status: boolean;
        buildingId: number;
        building: {
          buildingCode: string;
          buildingName: string;
          status: boolean;
        };
      };
    })
  | AssetCategory
  | EquipmentType
  | Division;

type SortOption = { value: string; label: string };

type BaseConfig = {
  label: string;
  group: MasterGroup;
  codeLabel: string;
  nameLabel: string;
  sortOptions: readonly SortOption[];
  usage: (tx: Prisma.TransactionClient, id: number) => Promise<MasterUsage>;
};

type BuildingConfig = BaseConfig & {
  slug: "buildings";
  toDto: (row: Building) => MasterDto;
};

type FloorConfig = BaseConfig & {
  slug: "floors";
  toDto: (
    row: Floor & {
      building: { buildingCode: string; buildingName: string; status: boolean };
    },
  ) => MasterDto;
};

type RoomConfig = BaseConfig & {
  slug: "rooms";
  toDto: (
    row: Room & {
      floor: {
        floorCode: string;
        floorName: string;
        status: boolean;
        buildingId: number;
        building: {
          buildingCode: string;
          buildingName: string;
          status: boolean;
        };
      };
    },
  ) => MasterDto;
};

type AssetCategoryConfig = BaseConfig & {
  slug: "asset-categories";
  toDto: (row: AssetCategory) => MasterDto;
};

type EquipmentTypeConfig = BaseConfig & {
  slug: "equipment-types";
  toDto: (row: EquipmentType) => MasterDto;
};

type DivisionConfig = BaseConfig & {
  slug: "divisions";
  toDto: (row: Division) => MasterDto;
};

export type EntityConfig =
  | BuildingConfig
  | FloorConfig
  | RoomConfig
  | AssetCategoryConfig
  | EquipmentTypeConfig
  | DivisionConfig;

function iso(value: Date): string {
  return value.toISOString();
}

export const ENTITY_CONFIGS = {
  buildings: {
    slug: "buildings",
    label: "Gedung",
    group: "location",
    codeLabel: "Kode Gedung",
    nameLabel: "Nama Gedung",
    sortOptions: [
      { value: "code", label: "Kode" },
      { value: "name", label: "Nama" },
      { value: "updatedAt", label: "Diperbarui" },
    ],
    usage: async (tx, id) => {
      const [children, usage] = await Promise.all([
        tx.floor.count({ where: { buildingId: id } }),
        countMasterAssetUsage(tx, { buildingId: id }),
      ]);
      return { children, ...usage };
    },
    toDto: (row) => ({
      id: row.id,
      code: row.buildingCode,
      name: row.buildingName,
      isActive: row.status,
      effectiveActive: row.status,
      parentId: null,
      parentName: null,
      parentCode: null,
      description: row.description,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }),
  },
  floors: {
    slug: "floors",
    label: "Lantai",
    group: "location",
    codeLabel: "Kode Lantai",
    nameLabel: "Nama Lantai",
    sortOptions: [
      { value: "floorOrder", label: "Urutan" },
      { value: "code", label: "Kode" },
      { value: "name", label: "Nama" },
    ],
    usage: async (tx, id) => {
      const [children, usage] = await Promise.all([
        tx.room.count({ where: { floorId: id } }),
        countMasterAssetUsage(tx, { floorId: id }),
      ]);
      return { children, ...usage };
    },
    toDto: (row) => ({
      id: row.id,
      code: row.floorCode,
      name: row.floorName,
      isActive: row.status,
      effectiveActive: row.status && row.building.status,
      parentId: row.buildingId,
      parentName: row.building.buildingName,
      parentCode: row.building.buildingCode,
      description: null,
      floorOrder: row.floorOrder,
      buildingId: row.buildingId,
      buildingName: row.building.buildingName,
      buildingCode: row.building.buildingCode,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }),
  },
  rooms: {
    slug: "rooms",
    label: "Ruang",
    group: "location",
    codeLabel: "Kode Ruang",
    nameLabel: "Nama Ruang",
    sortOptions: [
      { value: "code", label: "Kode" },
      { value: "name", label: "Nama" },
    ],
    usage: async (tx, id) => ({
      children: 0,
      ...(await countMasterAssetUsage(tx, { roomId: id })),
    }),
    toDto: (row) => ({
      id: row.id,
      code: row.roomCode,
      name: row.roomName,
      isActive: row.status,
      effectiveActive:
        row.status && row.floor.status && row.floor.building.status,
      parentId: row.floorId,
      parentName: row.floor.floorName,
      parentCode: row.floor.floorCode,
      description: row.description,
      roomType: row.roomType,
      buildingId: row.floor.buildingId,
      buildingName: row.floor.building.buildingName,
      buildingCode: row.floor.building.buildingCode,
      floorId: row.floorId,
      floorName: row.floor.floorName,
      floorCode: row.floor.floorCode,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }),
  },
  "asset-categories": {
    slug: "asset-categories",
    label: "Kategori Aset",
    group: "classification",
    codeLabel: "Kode Kategori",
    nameLabel: "Nama Kategori",
    sortOptions: [
      { value: "code", label: "Kode" },
      { value: "name", label: "Nama" },
    ],
    usage: async (tx, id) => ({
      children: 0,
      ...(await countMasterAssetUsage(tx, { categoryId: id })),
    }),
    toDto: (row) => ({
      id: row.id,
      code: row.categoryCode,
      name: row.categoryName,
      isActive: row.isActive,
      effectiveActive: row.isActive,
      parentId: null,
      parentName: null,
      parentCode: null,
      description: row.description,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }),
  },
  "equipment-types": {
    slug: "equipment-types",
    label: "Tipe Peralatan",
    group: "classification",
    codeLabel: "Kode Tipe",
    nameLabel: "Nama Tipe",
    sortOptions: [
      { value: "code", label: "Kode" },
      { value: "name", label: "Nama" },
      { value: "family", label: "Family" },
    ],
    usage: async (tx, id) => ({
      children: 0,
      ...(await countMasterAssetUsage(tx, { equipmentTypeId: id })),
    }),
    toDto: (row) => ({
      id: row.id,
      code: row.equipmentTypeCode,
      name: row.equipmentTypeName,
      isActive: row.isActive,
      effectiveActive: row.isActive,
      parentId: null,
      parentName: null,
      parentCode: null,
      description: row.description,
      equipmentFamily: row.equipmentFamily,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }),
  },
  divisions: {
    slug: "divisions",
    label: "Divisi",
    group: "classification",
    codeLabel: "Kode Divisi",
    nameLabel: "Nama Divisi",
    sortOptions: [
      { value: "code", label: "Kode" },
      { value: "name", label: "Nama" },
    ],
    usage: async (tx, id) => ({
      children: 0,
      ...(await countMasterAssetUsage(tx, { divisionId: id })),
    }),
    toDto: (row) => ({
      id: row.id,
      code: row.divisionCode,
      name: row.divisionName,
      isActive: row.isActive,
      effectiveActive: row.isActive,
      parentId: null,
      parentName: null,
      parentCode: null,
      description: row.description,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }),
  },
} satisfies Record<MasterEntitySlug, EntityConfig>;

export function isMasterEntitySlug(value: string): value is MasterEntitySlug {
  return value in ENTITY_CONFIGS;
}

export function getEntityConfig(slug: string): EntityConfig | null {
  return isMasterEntitySlug(slug) ? ENTITY_CONFIGS[slug] : null;
}

export function toAuditValues(dto: MasterDto): Record<string, unknown> {
  return {
    id: dto.id,
    code: dto.code,
    name: dto.name,
    isActive: dto.isActive,
    effectiveActive: dto.effectiveActive,
    parentId: dto.parentId,
    description: dto.description,
    ...(dto.floorOrder !== undefined ? { floorOrder: dto.floorOrder } : {}),
    ...(dto.roomType !== undefined ? { roomType: dto.roomType } : {}),
    ...(dto.equipmentFamily !== undefined
      ? { equipmentFamily: dto.equipmentFamily }
      : {}),
  };
}
