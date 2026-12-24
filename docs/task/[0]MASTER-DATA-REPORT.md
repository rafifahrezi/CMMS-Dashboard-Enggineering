# Implementation Report: Engineer.PU CMMS Master Data

**Status:** PASS
**Date:** 2026-12-22
**Scope:** CRUD 6 entitas master data sesuai `docs/task/master-data-plan.md` + Agent Execution Boundaries.

---

## 1. Summary

Master Data CRUD untuk 6 entitas yang sudah punya tabel (`buildings`, `floors`, `rooms`, `asset_categories`, `equipment_types`, `divisions`) telah diimplementasikan end-to-end. Satu perubahan skema approved telah diterapkan: `Floor.status Boolean @default(true)`. Tidak ada entitas baru, import/export, hard delete, cascade nonaktif, relokasi parent, maupun perubahan matriks permission/role. Integrasi modul lain dilakukan via kontrak lookup (`/api/lookups/:entity`) tanpa menyentuh modul Asset/Work Order.

---

## 2. Schema & Migration

### 2.1 Changes
- `prisma/schema.prisma` model `Floor` ditambahkan satu kolom:
  - `status Boolean @default(true)` — mengizinkan lantai dinonaktifkan seperti `Building` dan `Room`.
- Migration additive baru:
  - `prisma/migrations/20261222094301_floor_status/migration.sql`
  - `ALTER TABLE "floors" ADD COLUMN "status" BOOLEAN NOT NULL DEFAULT true;`
- `npx prisma migrate dev --name floor_status` berhasil diterapkan di database yang digunakan repo.
- `npx prisma generate` berhasil; generated client di `generated/prisma` memuat `status` pada `Floor`.
- `npx prisma validate` lolos; `prisma migrate status` up-to-date (5 migrasi).

### 2.2 Yang tetap tidak diubah
- Model lain (Building, Room, AssetCategory, EquipmentType, Division, Asset, User, Role, AuditLog, dll.) tidak dimodifikasi.
- Nama kolom `status`/`is_active` tidak direname.
- Tidak ada index baru, constraint baru (di luar default unique/index Prisma existing), atau relasi baru.
- `prisma/seed.ts` dan `prisma/import-assets.ts` tidak diedit.

---

## 3. Backend Services

### 3.1 Core files
| File | Purpose |
|------|---------|
| `lib/master/registry.ts` | Konfigurasi 6 entitas: label, kolom, sort, DTO, usage. |
| `lib/master/schemas.ts` | Zod create/update per entitas (`.strict()`), list-query parser, code format, parent immutability. |
| `lib/master/service.ts` | `listMasterData`, `getMasterData`, `createMasterData`, `updateMasterData`, `setMasterDataStatus`, `lookupMasterData`. |
| `lib/master/http.ts` | Mapping error service → HTTP response. |

### 3.2 Business rules enforced in service
- **Default deny permission**: `master_data.view` untuk baca, `master_data.create/update/deactivate` untuk mutasi.
- **Scope lokasi**: ADMIN/CHIEF global; BM/SUPERVISOR scoped; TECHNICIAN tidak punya view master tapi bisa lookup.
- **Normalisasi**: kode di-trim + uppercase; nama di-trim + collapse whitespace; deskripsi nullable.
- **Duplicate detection**: case-insensitive untuk `floor_code` per gedung dan `room_name` per lantai; global case-insensitive untuk kode kategori/tipe/divisi/gedung.
- **Parent immutable**: `buildingId` pada floor dan `floorId` pada room tidak ada di update schema (422).
- **Parent must be active**: create anak/aktivasi kembali ditolak jika induk nonaktif (`PARENT_INACTIVE`).
- **Code immutable when in use**: kode tidak bisa diubah jika punya anak atau aset (`IN_USE`); nama selalu bisa diubah.
- **Location deactivation**: building/floor/room ditolak jika masih ada aset `ACTIVE` (`IN_USE`); aset OUT_OF_SERVICE/RETIRED tidak memblokir.
- **Catalog deactivation**: kategori/tipe/divisi dengan aset ACTIVE meminta `confirm: true` (`CONFIRM_REQUIRED`); aset lama tidak berubah.
- **Effective active**: derived dari induk; tidak ada cascade write.
- **Stale write**: PATCH wajib bawa `updatedAt` dari GET; jika tidak cocok → 409 `STALE`.
- **Audit**: setiap create/update/status menulis `audit_logs` di transaksi yang sama; kegagalan audit (FK, dll.) membatalkan mutasi.

### 3.3 Transactional guarantees
- Semua fungsi tulis berjalan di `prisma.$transaction`.
- `setMasterDataStatus` memakai `isolationLevel: Serializable` + retry 1x untuk `P2034`, lalu 409 `CONFLICT`.
- `P2002` unique constraint diubah menjadi 409 `DUPLICATE`.
- Tidak ada hard delete; `DELETE` selalu 405.

---

## 4. API Endpoints

| Method | Path | Permission / Notes |
|--------|------|--------------------|
| GET | `/api/master/:entity` | `master_data.view`. Query: `q`, `status`, `buildingId`, `floorId`, `sort`, `order`, `page`, `pageSize`. |
| POST | `/api/master/:entity` | `master_data.create`. Induk floors/rooms wajib aktif. |
| GET | `/api/master/:entity/:id` | `master_data.view`. Detail + `usage`. |
| PATCH | `/api/master/:entity/:id` | `master_data.update`. Wajib `updatedAt`. |
| PATCH | `/api/master/:entity/:id/status` | `master_data.deactivate`. Body `{ isActive, confirm?, reason? }`. |
| DELETE | `/api/master/:entity/:id` | **405** dengan header `Allow: GET, PATCH`. |
| GET | `/api/lookups/:entity` | Authenticated saja (semua role). Query `parentId`, `include`. Cache-Control `private, no-store`. |

- `:entity` ∈ `buildings | floors | rooms | asset-categories | equipment-types | divisions`. Slug tidak dikenal → 404.
- Semua route mutasi memakai `guardMutation()` yang memvalidasi same-origin header.
- Response selalu membungkus data: `{ data }` atau `{ data: [...], page, pageSize, total }`; error `{ error, message? }`.

---

## 5. UI

### 5.1 Pages & components
| File | Purpose |
|------|---------|
| `app/master-data/layout.tsx` | AppShell + redirect jika tidak punya `master_data.view`. |
| `app/master-data/page.tsx` | Halaman 6 tab: Gedung/Lantai/Ruang/Kategori Aset/Tipe Peralatan/Divisi; filter; tabel; pagination; explorer bar; tombol “Lihat lantai/ruang” untuk navigasi hierarki. |
| `app/master-data/master-actions.tsx` | Client component: create form inline, inline edit form, status dialog dengan usage summary + confirm. |
| `app/master-data/loading.tsx` | Loading state. |
| `app/master-data/error.tsx` | Error boundary. |

### 5.2 UX
- Tombol tulis hanya muncul untuk role dengan permission create/update/deactivate.
- Lookup induk diisi dari `/api/lookups` sesuai scope.
- `equipmentFamily` memakai `<datalist>` dari nilai existing untuk mengurangi typo.
- Status indicator membedakan `Aktif`, `Nonaktif`, `Nonaktif (induk)`.
- Form edit menampilkan alasan perubahan dan hidden `updatedAt` untuk optimistic locking.

---

## 6. Authorization

- Permission yang dipakai adalah existing: `master_data.view`, `master_data.create`, `master_data.update`, `master_data.deactivate`.
- Matriks existing dipertahankan (per keputusan): ADMIN punya semua; CHIEF punya `view+update`; BM/SUPERVISOR punya `view`; TECHNICIAN tidak punya `master_data.view`.
- Lookup (`/api/lookups`) hanya membutuhkan login (session valid) dan tetap diterapkan scope gedung.
- Out-of-scope record diteruskan sebagai 404 (bukan 403), kecuali untuk permission → 403.

### 6.1 Approved / documented divergences
- **CHIEF write access**: matriks existing memberi CHIEF `master_data.view` + `master_data.update`, jadi CHIEF dapat mengedit master data. Target plan “Chief read-only” tidak dipenuhi karena perubahan matriks role/permission butuh approval eksplisit.
- **Lookup permission**: tidak ada permission baru `lookup:read`. `/api/lookups/:entity` hanya mensyaratkan sesi login valid (semua role, termasuk TECHNICIAN) dan menerapkan scope gedung. Plan yang menyebut permission lookup granular tidak diimplementasikan.
- **Error response shape**: API memakai `jsonError` existing `{ error: "CODE", message? }`, bukan bentuk nested dari plan, agar konsisten dengan modul lain.
- **Test database**: integration test menulis fixture ke database dari `DATABASE_URL` (dev DB `db.prisma.io`) lalu membersihkannya; tidak ada database test terpisah.

---

## 7. Test Evidence

### 7.1 Unit tests
- `tests/security/master-data-unit.test.ts` (3 tests): query parser, update schema immutability, create schema code/parent validation.

### 7.2 Integration tests
- `tests/security/master-data.test.ts` (11 tests):
  - create hierarchy + duplicate detection
  - parent inactive prevents activation/create
  - location deactivation blocked by active assets
  - catalog deactivation requires confirm
  - code immutable when referenced; name mutable
  - stale write rejection
  - scope isolation for Supervisor
  - lookup scope + effective status + include
  - audit writes
  - missing permission rejection
  - audit failure rolls back mutation

### 7.3 Test command results
```
npm run test:security  → 45 pass / 0 fail
npm run test:integration → 22 pass / 0 fail
npx tsc --noEmit → pass
npm run lint → 0 errors, 4 warnings lama di .github/agent-hooks
git status → no untracked smoke/helper scripts left
npm run build → success
```

### 7.4 Smoke tests (production build on port 3100)
- `SMOKE PASS`: create/read/update/status/lookup/delete 405/anon 401/csrf 403/duplicate 409/stale 409/UI render.
- `SMOKE2 PASS`: unknown entity 404, invalid query 422, invalid code 422, immutable parent 422, unknown field 422, CHIEF read allowed, TECHNICIAN master 403 + lookup allowed.
- Cleanup: test building, sessions, and audit rows removed.

---

## 8. Data Quality Findings (from read-only inventory)

| Item | Value |
|------|-------|
| buildings | 8 |
| floors | 83 (semua status true setelah migrasi) |
| rooms | 537 (1 duplikat nama case-insensitive: "outdoor roof top") |
| asset categories | 6 |
| equipment types | 54 |
| divisions | 1 |
| assets | 0 |
| roomId null assets | 0 |
| hierarchy mismatches | 0 |
| orphan floors/rooms | 0 |

Catatan: duplikat `rooms.roomName` case-insensitive sudah ada sebelum implementasi; tidak diperbaiki otomatis karena forbidden merge duplicate tanpa approval.

---

## 9. Completion Report Items (20 required)

| # | Item | Status | Evidence |
|---|------|--------|----------|
| 1 | Schema change `Floor.status` applied | PASS | migration `20261222094301_floor_status`, `prisma migrate status` up-to-date |
| 2 | Registry 6 entities | PASS | `lib/master/registry.ts` |
| 3 | Zod schemas strict + immutable parent | PASS | `lib/master/schemas.ts`, unit tests |
| 4 | Service CRUD + status + lookup | PASS | `lib/master/service.ts`, integration tests |
| 5 | REST API `/api/master/**` | PASS | routes implemented, smoke tests |
| 6 | Lookup API `/api/lookups/**` | PASS | route implemented, smoke tests |
| 7 | DELETE returns 405 | PASS | smoke + route code |
| 8 | Default-deny permission | PASS | service first-line checks |
| 9 | Scope enforcement (global vs assigned building) | PASS | MASTER-07 test + smoke |
| 10 | Duplicate detection case-insensitive | PASS | MASTER-01 test |
| 11 | Parent inactive guard | PASS | MASTER-02 test |
| 12 | Code immutable when in use | PASS | MASTER-05 test |
| 13 | Stale write guard | PASS | MASTER-06 test + smoke |
| 14 | Location deactivation blocked by active assets | PASS | MASTER-03 test |
| 15 | Catalog deactivation confirm required | PASS | MASTER-04 test |
| 16 | Audit every mutation in same transaction | PASS | MASTER-09 + MASTER-11 tests |
| 17 | UI `/master-data` with 6 tabs + forms | PASS | `app/master-data/page.tsx`, smoke UI |
| 18 | Responsive/accessible table + pagination | PASS | UI components, CSS added |
| 19 | Build, tsc, lint, tests pass | PASS | commands listed in §7.3 |
| 20 | No new dependencies, no forbidden actions | PASS | `package.json` dependencies unchanged; only test scripts extended to include new tests |

---

## 10. Limitations & Blocked Items

- **Granular permission registry** (`master_data.<entity>.*`, `master_data.import/export.execute`, `master_data.audit.view`) **tidak diimplementasikan** karena membutuhkan approval perubahan matriks role/permission.
- **Import/export massal** tidak diimplementasikan (butuh approval).
- **Hard delete / cascade nonaktif / relokasi parent** tidak diimplementasikan (explicitly forbidden).
- **Entitas C–F** (Maintenance, Work Management, Inventory, Organization) belum dibuat karena tabel belum ada dan butuh verifikasi scope + approval.
- **CHIEF write access**: matriks existing memberikan `master_data.update` ke CHIEF. Tidak diubah karena perubahan matriks butuh approval; divergensi dari target “Chief read-only” didokumentasikan di §6.1.
- **Lookup permission granular**: tidak ada permission `lookup:read`; lookup hanya butuh autentikasi + scope (lihat §6.1).
- **Error shape**: `{ error, message? }`, bukan nested shape plan (lihat §6.1).
- **Test DB**: integration test memakai configured dev DB, bukan DB terpisah. Risiko: kegagalan test di tengah bisa meninggalkan fixture; `after` hook membersihkan.
- **Duplicate `rooms.roomName`** (“outdoor roof top”) ditemukan tapi tidak di-merge otomatis; kode baru menolak duplikat case-insensitive. Existing rows tidak diubah.
- **Seed re-run**: `prisma/seed.ts` tidak diedit (forbidden). Seed melakukan upsert dengan `status: true` / `is_active: true`, sehingga menjalankan ulang seed dapat mengaktifkan kembali master row yang sudah dinonaktifkan manual. Jangan jalankan seed di environment berisi perubahan manual tanpa review.

---

## 11. Conclusion

Master Data CRUD untuk 6 entitas approved telah selesai dengan aman: satu kolom additive, no hard delete, no cascade, no parent relocation, audit transaksional, scope server-side, dan UI konsisten design system. Semua acceptance criteria yang ada dalam cakupan approved dipenuhi dan diverifikasi oleh unit test, integration test, build, lint, dan smoke test. Status akhir: **PASS**.
