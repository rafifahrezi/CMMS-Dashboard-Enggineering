# ERD — CMMS Asset Foundation (Engineer.PU)

Entity Relationship Diagram untuk database PostgreSQL CMMS. Source of truth: `prisma/schema.prisma` + `prisma/migrations/*`. Folder `generated/` adalah output Prisma Client (mirror schema, jangan diedit manual).

## Diagram

```mermaid
erDiagram
    BUILDINGS ||--o{ FLOORS : "has"
    FLOORS ||--o{ ROOMS : "has"
    BUILDINGS ||--o{ ASSETS : "located in"
    FLOORS ||--o{ ASSETS : "located in"
    ROOMS |o--o{ ASSETS : "located in"
    ASSET_CATEGORIES ||--o{ ASSETS : "classifies"
    EQUIPMENT_TYPES ||--o{ ASSETS : "types"
    DIVISIONS ||--o{ ASSETS : "owns"

    BUILDINGS {
        int id PK
        text building_code UK
        text building_name
        text description
        boolean status
        timestamp created_at
        timestamp updated_at
    }

    FLOORS {
        int id PK
        int building_id FK
        text floor_code
        text floor_name
        text legacy_floor_id
        int floor_order
        timestamp created_at
        timestamp updated_at
    }

    ROOMS {
        int id PK
        int floor_id FK
        text room_code
        text room_name
        text room_type
        text description
        boolean status
        timestamp created_at
        timestamp updated_at
    }

    ASSET_CATEGORIES {
        int id PK
        text category_code UK
        text category_name
        text description
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    EQUIPMENT_TYPES {
        int id PK
        text equipment_type_code UK
        text equipment_type_name
        text equipment_family
        text description
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    DIVISIONS {
        int id PK
        text division_code UK
        text division_name
        text description
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    ASSETS {
        int id PK
        text asset_code UK
        text asset_name
        text no_asset
        int equipment_type_id FK
        int category_id FK
        int division_id FK
        int building_id FK
        int floor_id FK
        int room_id FK
        AssetStatus status
        text description
        text manufacturer
        text model
        text serial_number
        timestamp installation_date
        timestamp created_at
        timestamp updated_at
    }
```

## Tabel & Relasi

| Tabel | Peran | Primary Key | Unique | Foreign Key → target | onDelete |
|---|---|---|---|---|---|
| `buildings` | Root lokasi (gedung) | `id` | `building_code` | — | — |
| `floors` | Lantai per gedung | `id` | `(building_id, floor_code)` | `building_id` → `buildings.id` | RESTRICT |
| `rooms` | Ruang per lantai | `id` | `(floor_id, room_name)` | `floor_id` → `floors.id` | RESTRICT |
| `asset_categories` | Master kategori aset | `id` | `category_code` | — | — |
| `equipment_types` | Master tipe peralatan | `id` | `equipment_type_code` | — | — |
| `divisions` | Master divisi pemilik | `id` | `division_code` | — | — |
| `assets` | Aset engineering (inti) | `id` | `asset_code` | `equipment_type_id` → `equipment_types.id`, `category_id` → `asset_categories.id`, `division_id` → `divisions.id`, `building_id` → `buildings.id`, `floor_id` → `floors.id`, `room_id` → `rooms.id` (nullable) | RESTRICT |

Semua FK memakai `ON UPDATE CASCADE`. `assets.room_id` nullable; kolom FK lain NOT NULL.

## Enum

`AssetStatus`: `ACTIVE` (default) | `OUT_OF_SERVICE` | `RETIRED`.

## Index (Database)

| Tabel | Index | Catatan |
|---|---|---|
| `assets` | `asset_code` (UNIQUE) | Kode aset |
| `assets` | `building_id`, `floor_id`, `room_id`, `equipment_type_id`, `category_id`, `division_id` | Semua FK terindeks |
| `assets` | `status` | Filter status |
| `assets` | `no_asset` | Pencarian nomor aset (tidak unique) |
| `floors` | `building_id` | Redundan — prefix dari UNIQUE `(building_id, floor_code)` |
| `floors` | `(building_id, floor_code)` (UNIQUE) | |
| `rooms` | `floor_id` | Redundan — prefix dari UNIQUE `(floor_id, room_name)` |
| `rooms` | `(floor_id, room_name)` (UNIQUE) | |

## Volume Data Saat Ini

| Entitas | Jumlah | Sumber |
|---|---|---|
| Buildings | 8 | `prisma/seed.ts` |
| Asset Categories | 6 | `prisma/seed.ts` |
| Divisions | 1 | `prisma/seed.ts` |
| Equipment Types | 54 | `prisma/seed.ts` |
| Floors | 83 | `prisma/seed.ts` |
| Rooms | 537 | `prisma/seed.ts` |
| Assets | 1.247 | `prisma/import-assets.ts` |

## Catatan DBA

1. **Redundansi lokasi di `assets`.** `assets` menyimpan `building_id`, `floor_id`, dan `room_id` sekaligus. Tidak ada constraint yang menjamin `assets.floor_id = rooms.floor_id` atau `assets.building_id = floors.building_id`. Risiko: aset tercatat di lantai/gedung yang berbeda dari ruangnya. Rekomendasi (saat data membesar): validasi di application layer, composite FK, atau trigger; alternatifnya cukup simpan `room_id` dan derive lokasi via join.
2. **RESTRICT di semua FK.** Master data (building, floor, room, kategori, tipe, divisi) tidak bisa dihapus selama masih direferensikan aset. Ini melindungi integritas; nonaktifkan lewat kolom `status`/`is_active` alih-alih delete.
3. **Index redundan.** `floors_building_id_idx` dan `rooms_floor_id_idx` tercakup oleh unique index yang diawali kolom yang sama. Kandidat drop untuk mengurangi write overhead.
4. **Index komposit dashboard.** Query KPI dashboard (jumlah aset per gedung per status) akan memanfaatkan `(building_id, status)` — pertimbangkan composite index ini bila data aset membesar.
5. **`updated_at` tanpa default DB.** Kolom `updated_at` NOT NULL tanpa default; insert via SQL mentah wajib mengisi nilainya (Prisma mengisinya otomatis).
6. **Belum ada tabel di luar scope asset master.** Modul Maintenance, Work Request, Work Order, Inventory, Report, User Management (menu sidebar) belum memiliki tabel di schema.
