# Rencana Implementasi: Master Data (`/master-data`) — Engineer.PU

Fitur 7 dari `SCOPE-PER-FITUR.md`. Stack: Next.js 16 (App Router), React 19, Prisma 7, PostgreSQL.

**Cakupan sekarang:** CRUD enam master yang sudah ada tabelnya: `buildings`, `floors`, `rooms`, `asset_categories`, `equipment_types`, `divisions`.
**Bukan cakupan sekarang:** prioritas, SLA, vendor, template checklist, batas approval. Tabelnya belum ada, jadi jangan dibuat di tahap ini.

**Prasyarat:** fitur User Management (`USER-MANAGEMENT-PLAN.md`) langkah 1–3 selesai: `requireUser()`, `can()`, `buildingIds()`, peta izin, dan tabel `audit_logs`. Tanpa itu, route di bawah tidak punya siapa yang bisa dicek. Repo belum diperiksa, jadi cek juga apakah `zod` dan test runner sudah terpasang.

---

## 1. Perubahan terhadap SCOPE-PER-FITUR.md

| Di dokumen | Keputusan | Alasan |
|---|---|---|
| `floors` dianggap punya status nonaktif | **Tambah kolom `floors.status Boolean @default(true)`** | ERD: `floors` tidak punya kolom status atau `is_active`, padahal aturan meminta lantai bisa dinonaktifkan. Ini satu-satunya perubahan skema. |
| "pakai `status` atau `is_active`" | API memakai satu nama: **`isActive`**. Registry memetakan ke kolom aslinya | Lokasi (`buildings`, `floors`, `rooms`) memakai `status`, katalog memakai `is_active`. Tidak perlu rename kolom, cukup disembunyikan di registry. |
| Tabel peran: Supervisor `Lihat \| Lihat` | Diperbaiki: Supervisor **scope Tim (gedung), aksi Lihat** | Salah ketik di kolom scope. |
| Chief: ubah SLA, prioritas, checklist | **Ditunda** sampai tabelnya ada. Sekarang Chief hanya Lihat | Tidak ada yang bisa diubah. Jangan buat izin kosong. |
| "Perubahan pada data yang **sudah dipakai** dicatat di audit log" | **Semua** mutasi master dicatat | Lebih sederhana dan lebih ketat. Tidak perlu cek "sudah dipakai atau belum" sebelum mencatat. |
| "Dropdown tetap terbaca" untuk Petugas | Endpoint terpisah `GET /api/lookups/:entity`, terbuka untuk semua role, **tetap dibatasi gedung** | Petugas tidak punya izin master, tapi form laporan butuh daftar lokasi. Scope WR menyebut lokasi dibatasi pada gedung pembuat. |
| "Menonaktifkan gedung/lantai dengan aset ACTIVE ditolak **atau** diberi peringatan" | Gedung/lantai/ruang: **ditolak** (409). Kategori/tipe/divisi: **peringatan + konfirmasi eksplisit** | Keputusan dibuat tegas: lokasi yang dipakai aset aktif tidak boleh hilang dari dropdown. Kategori dan tipe hanya berhenti muncul untuk aset baru. |
| Tidak disebut | Tidak ada cascade nonaktif. Status efektif **diturunkan** dari induk | Menonaktifkan gedung tidak mengubah 10+ lantai dan puluhan ruang. Mengaktifkan kembali cukup satu langkah. |
| Tidak disebut | `floors.building_id` dan `rooms.floor_id` **immutable** | ERD catatan 1: `assets` menyimpan `building_id`, `floor_id`, `room_id` sekaligus tanpa constraint. Memindahkan lantai ke gedung lain membuat aset tidak konsisten. |
| Tidak disebut | Kode (`*_code`) hanya bisa diubah **selama belum dipakai** | Script impor dan modul lain mengacu pada kode. |
| "CRUD" | **Tidak ada hard delete.** `DELETE` selalu 405 | FK RESTRICT sudah melindungi. Salah ketik cukup dinonaktifkan. |

---

## 2. Perubahan skema (satu saja)

```prisma
model Floor {
  // ...kolom yang sudah ada...
  status Boolean @default(true)   // BARU: true = aktif
}
```

- Migrasi: `prisma migrate dev --name floor_status`. Semua 83 lantai yang ada otomatis `true`.
- Jangan ubah model lain. Jangan rename kolom `status`/`is_active`.
- Jangan tambah index baru. Data 1.247 aset tidak membutuhkannya. Kalau nanti data membesar, ikuti ERD catatan 4: `(building_id, status)` di `assets`.

---

## 3. Entitas dan aturan per entitas

Satu registry (`lib/master/registry.ts`) memetakan enam entitas ke satu set endpoint. Enam entitas bentuk CRUD-nya sama, jadi tiga puluh route terpisah tidak diperlukan.

| Slug (`:entity`) | Model | Kode | Nama | Kolom aktif | Induk (immutable) | Unik | Dipakai oleh |
|---|---|---|---|---|---|---|---|
| `buildings` | Building | `building_code` | `building_name` | `status` | — | `building_code` global | `floors`, `assets.building_id` |
| `floors` | Floor | `floor_code` | `floor_name` | `status` (baru) | `building_id` | `(building_id, floor_code)` | `rooms`, `assets.floor_id` |
| `rooms` | Room | `room_code` (bebas) | `room_name` | `status` | `floor_id` | `(floor_id, room_name)` | `assets.room_id` |
| `asset-categories` | AssetCategory | `category_code` | `category_name` | `is_active` | — | `category_code` global | `assets.category_id` |
| `equipment-types` | EquipmentType | `equipment_type_code` | `equipment_type_name` | `is_active` | — | `equipment_type_code` global | `assets.equipment_type_id` |
| `divisions` | Division | `division_code` | `division_name` | `is_active` | — | `division_code` global | `assets.division_id` |

Kolom tambahan yang boleh diubah: `description` (semua), `floor_order` (floors), `room_type` dan `room_code` (rooms), `equipment_family` (equipment-types).
Kolom yang **tidak boleh** diubah lewat API: `id`, `created_at`, `legacy_floor_id` (hanya dipakai script impor).

### Aturan yang berlaku

1. **Normalisasi.** Kode di-`trim` dan diubah ke huruf besar. Nama di-`trim` dan spasi ganda diringkas. Cek duplikat untuk `floor_code` dan `room_name` dilakukan tanpa membedakan huruf besar/kecil (`mode: "insensitive"`), karena unique constraint Postgres membedakannya.
2. **Format kode:** `^[A-Za-z0-9][A-Za-z0-9._-]*$`, maksimum 30 karakter. Cek dulu isi `prisma/seed.ts`: kalau ada kode seed yang melanggar pola ini, longgarkan polanya, jangan ubah data seed.
3. **Kode immutable setelah dipakai.** Kode boleh diubah hanya jika jumlah referensi (anak + aset) = 0. Selain itu 409 `IN_USE`. Nama selalu boleh diubah.
4. **Induk immutable.** `buildingId` pada floor dan `floorId` pada room tidak ada di skema zod update (`.strict()` menolaknya, 422).
5. **Nonaktifkan lokasi (building/floor/room):** tolak 409 `IN_USE` jika ada aset `ACTIVE` di bawahnya (`assets.building_id`, `floor_id`, atau `room_id`). Aset `OUT_OF_SERVICE` dan `RETIRED` tidak memblokir, tapi jumlahnya ikut di respons.
6. **Nonaktifkan katalog (category/type/division):** jika ada aset ACTIVE yang memakainya, balas 409 `CONFIRM_REQUIRED` dengan jumlahnya. Klien mengulang dengan `{ "confirm": true }`. Aset yang ada tidak berubah. Item hanya hilang dari dropdown untuk aset baru.
7. **Aktifkan kembali anak di bawah induk nonaktif:** tolak 409 `PARENT_INACTIVE`.
8. **Status efektif diturunkan:** ruang tampil di dropdown hanya jika ruang, lantai, dan gedungnya aktif. Tidak ada cascade ke kolom.
9. **Dua Admin mengedit bersamaan:** `PATCH` wajib membawa `updatedAt` dari `GET` terakhir. Pakai `updateMany({ where: { id, updatedAt } })`. Jika 0 baris, 409 `STALE`.
10. **Audit:** setiap create, update, dan ubah status menulis `audit_logs` di transaksi yang sama. Gagal audit berarti perubahan batal.

---

## 4. Scope baca per role

| Role | `/master-data` | Gedung/lantai/ruang | Kategori/tipe/divisi | Tulis |
|---|---|---|---|---|
| Admin | ✅ | Semua | Semua | ✅ penuh |
| Chief | ✅ | Semua | Semua | ❌ (SLA/prioritas/checklist menyusul) |
| Building Manager | ✅ | Hanya gedung yang ditetapkan | Semua (data global) | ❌ |
| Supervisor | ✅ | Hanya gedung yang ditetapkan | Semua | ❌ |
| Petugas | ❌ tidak ada menu | Lewat `/api/lookups` saja, hanya gedungnya | Lewat `/api/lookups` | ❌ |

Filter scope lokasi (di service, bukan di UI):
- `buildings`: `id IN buildingIds(user)`
- `floors`: `buildingId IN buildingIds(user)`
- `rooms`: `floor.buildingId IN buildingIds(user)`
- Admin/Chief: tanpa filter. Katalog: tanpa filter.
- Id di luar scope → **404**, bukan 403.

---

## 5. Arsitektur

```
prisma/schema.prisma                           + Floor.status (satu-satunya perubahan skema)
lib/permissions.ts                             + master:read, master:write, lookup:read
lib/audit.ts                                   tulis audit_logs (dipakai users dan master)
lib/master/registry.ts                         konfigurasi 6 entitas
lib/master/schemas.ts                          zod create/update per entitas (.strict())
lib/master/service.ts                          list, get, create, update, setActive, lookup
lib/api.ts                                     handle() pemetaan error -> HTTP (dari User Management)
app/api/master/[entity]/route.ts               GET list, POST create
app/api/master/[entity]/[id]/route.ts          GET detail, PATCH update, DELETE (405)
app/api/master/[entity]/[id]/status/route.ts   PATCH aktif/nonaktif
app/api/lookups/[entity]/route.ts              GET dropdown (semua role)
app/master-data/...                            UI
```

### 5.1 Instruksi spesifik per file

**`lib/permissions.ts`**
- Tambah `"master:read"`, `"master:write"`, `"lookup:read"` ke `Action`.
- `ADMIN`: ketiganya. `CHIEF`, `BUILDING_MANAGER`, `SUPERVISOR`: `master:read` dan `lookup:read`. `PETUGAS`: hanya `lookup:read`.
- Jangan tambah izin SLA/prioritas/checklist sekarang.

**`lib/audit.ts`**
- Satu fungsi: `audit(tx, { actor, action, entityType, entityId, before, after })`. Menerima klien transaksi, bukan `prisma` global.
- Aksi master: `MASTER_CREATE`, `MASTER_UPDATE`, `MASTER_DEACTIVATE`, `MASTER_ACTIVATE`. `entityType` = slug entitas (mis. `"floors"`).
- Jika di User Management audit masih ditulis langsung di `service.ts`, ekstrak ke file ini dulu dan pakai di kedua modul.

**`lib/master/registry.ts`**
- Satu objek per entitas: `{ slug, delegate, codeField, nameField, activeField, parent?, uniqueScope, usage(tx, id) }`.
- `usage()` mengembalikan `{ children, activeAssets, totalAssets }`. Dihitung dengan `count()` di dalam transaksi pemanggil.
- Slug tidak dikenal → `NotFoundError` (404). Jangan memakai nilai dari URL sebagai nama model Prisma. Cari lewat objek registry.

**`lib/master/schemas.ts`**
- Per entitas: `createSchema` dan `updateSchema`, keduanya `.strict()`.
- `updateSchema` **tidak boleh** memuat `buildingId`, `floorId`, `legacyFloorId`, dan hanya memuat kode jika entitasnya mengizinkan (aturan 3 dicek di service).
- `updateSchema` wajib memuat `updatedAt` (ISO string).
- List query: `q` maksimum 100 karakter, `status` ∈ `active | inactive | all` (default `active`), `pageSize` default 20 dan **maksimum 100**, filter induk `buildingId` (floors) dan `floorId` (rooms).

**`lib/master/service.ts`**
- Setiap fungsi menerima `actor` sebagai argumen pertama. Fungsi tulis memanggil `assertCan(actor, "master:write")` di baris pertama. Fungsi baca memanggil `assertCan(actor, "master:read")`.
- Fungsi tulis berjalan di `prisma.$transaction`. `setActive` memakai `isolationLevel: "Serializable"`, tangkap `P2034` dan coba ulang satu kali, lalu 409. Alasannya: aset bisa dibuat di antara pengecekan dan pembaruan.
- Tangkap `P2002` (unique) dan ubah menjadi 409 `DUPLICATE` dengan nama field. Jangan bocorkan pesan Prisma.
- `get()` mengembalikan `usage` supaya UI bisa menampilkan dampak sebelum menonaktifkan. `list()` **tidak** menghitung usage (hindari N+1).
- `lookup(actor, entity, { parentId?, include? })`:
  - hanya baris aktif dan status efektif aktif (aturan 8),
  - `include=<id>` menambahkan satu baris yang dipilih meski sudah nonaktif, supaya form edit aset tetap menampilkan nilai lamanya,
  - kembalikan hanya `{ id, code, name, parentId }`,
  - terapkan scope lokasi untuk **semua** role, termasuk Petugas.
- Semua query baca lokasi memakai scope bagian 4.

**`app/api/master/**/route.ts`**
- Di Next 16, `params` adalah `Promise`: `const { entity, id } = await params`.
- Pola: `parse zod → requireUser() → service → Response.json()`. Tanpa logika bisnis.
- `DELETE` pada `[id]/route.ts`: ekspor fungsi yang selalu mengembalikan 405 dengan header `Allow: GET, PATCH`.
- Semua route mutasi memeriksa header `Origin` sama dengan host.
- Jangan mengembalikan objek Prisma mentah. Gunakan DTO: `{ id, code, name, isActive, parentId?, ...kolomTambahan, createdAt, updatedAt }`.

**`app/api/lookups/[entity]/route.ts`**
- Hanya `GET`. Izin `lookup:read`. Boleh dipanggil Petugas.
- Header `Cache-Control: private, no-store`. Hasil bergantung pada user, jangan di-cache bersama.

**UI `app/master-data/**`**
- Satu halaman dengan enam tab. Lokasi: pilih gedung → daftar lantai → daftar ruang (muat saat dibuka, memakai filter `buildingId`/`floorId`, bukan endpoint pohon).
- Tombol tulis disembunyikan untuk non-Admin lewat `can()`. Itu hanya kenyamanan, server tetap menolak.
- Dialog nonaktifkan menampilkan `usage` dari `GET :id`. Untuk katalog dengan aset aktif, tombol konfirmasi mengirim `confirm: true`.
- Field `equipment_family` memakai saran dari nilai yang sudah ada, supaya salah ketik tidak membuat family baru.

---

## 6. Daftar route (REST)

Prefix: `/api`. Sukses: `{ "data": ... }`. Daftar: `{ "data": [...], "page", "pageSize", "total" }`. Error: `{ "error": { "code", "message", "details?" } }`. `:entity` ∈ `buildings | floors | rooms | asset-categories | equipment-types | divisions`.

| Method | Path | Siapa | Fungsi |
|---|---|---|---|
| GET | `/api/master/:entity` | Admin, Chief, BM, Supervisor (dalam scope) | List. Query: `q`, `status`, `buildingId`, `floorId`, `page`, `pageSize`. Urut: `floor_order` untuk floors, kode untuk lainnya. |
| POST | `/api/master/:entity` | Admin | Buat. Induk wajib untuk floors dan rooms dan harus aktif. |
| GET | `/api/master/:entity/:id` | Admin, Chief, BM, Supervisor (dalam scope) | Detail + `usage`. |
| PATCH | `/api/master/:entity/:id` | Admin | Ubah nama dan kolom tambahan, kode bila belum dipakai. Wajib `updatedAt`. |
| PATCH | `/api/master/:entity/:id/status` | Admin | Body: `{ isActive: boolean, confirm?: boolean }`. |
| DELETE | `/api/master/:entity/:id` | — | **Selalu 405.** |
| GET | `/api/lookups/:entity` | Semua role | Dropdown. Query: `parentId`, `include`. |

Tidak ada route `PUT`. Tidak ada impor massal lewat API. Data awal tetap lewat `prisma/seed.ts` dan `import-assets.ts`.

### Kode status

| Status | Kapan |
|---|---|
| 200 / 201 | Sukses / dibuat |
| 401 | Tidak login, sesi habis, atau user nonaktif |
| 403 | Login tapi tanpa izin, atau `PASSWORD_CHANGE_REQUIRED` |
| 404 | Tidak ada, slug tidak dikenal, atau di luar scope |
| 405 | `DELETE`, atau method lain yang tidak didukung |
| 409 | `DUPLICATE`, `IN_USE`, `CONFIRM_REQUIRED`, `PARENT_INACTIVE`, `STALE` |
| 422 | Gagal validasi zod, termasuk field immutable atau field tak dikenal |

---

## 7. Kontrak ke modul lain

- **Asset (`/assets`):** saat membuat atau mengubah aset, tolak `building_id`, `floor_id`, `room_id`, `category_id`, `equipment_type_id`, `division_id` yang nonaktif, **kecuali nilainya tidak berubah**. Validasi konsistensi lantai ∈ gedung dan ruang ∈ lantai tetap di modul Asset (ERD catatan 1). Form asset memakai `/api/lookups`, bukan `/api/master`.
- **WR dan WO nanti:** pakai `/api/lookups` untuk lokasi, dengan scope gedung yang sama.
- **Audit:** tampil di `/users/audit` (Admin). Tidak perlu halaman log khusus master di tahap ini.

---

## 8. Urutan kerja

1. **Migrasi `floors.status`.** *Selesai kalau:* `prisma validate` dan `migrate dev` bersih, semua lantai yang ada bernilai `true`, `seed` masih bisa diulang.
2. **Izin + `lib/audit.ts`.** *Selesai kalau:* `can()` mengembalikan hasil sesuai tabel bagian 4 untuk lima role.
3. **Registry + schemas + service + test.** *Selesai kalau* test lulus untuk:
   - `floor_code` unik per gedung dan `room_name` unik per lantai, termasuk beda huruf besar/kecil
   - kode diubah saat dipakai → 409, saat belum dipakai → berhasil
   - `buildingId` pada floor dan `floorId` pada room ditolak 422
   - nonaktifkan gedung/lantai/ruang dengan aset ACTIVE → 409 `IN_USE`, dengan aset OUT_OF_SERVICE saja → berhasil
   - nonaktifkan kategori dengan aset ACTIVE tanpa `confirm` → 409, dengan `confirm` → berhasil
   - aktifkan lantai di bawah gedung nonaktif → 409 `PARENT_INACTIVE`
   - `PATCH` dengan `updatedAt` usang → 409 `STALE`
   - audit gagal membatalkan perubahan
   - scope: Supervisor satu gedung hanya melihat lantai dan ruang gedung itu, id lain → 404
   - `lookup` mengembalikan baris `include` yang nonaktif, dan menyembunyikan ruang yang induknya nonaktif
4. **Route `/api/master/**` dan `/api/lookups/**`.** *Selesai kalau:* tiap baris tabel bagian 6 punya satu test request, dan `DELETE` mengembalikan 405 untuk semua entitas.
5. **UI `/master-data`.**
6. **Kontrak Asset (bagian 7).** Dikerjakan bersama modul Asset, bukan di PR ini.

Test cukup di level service dan route dengan runner yang sudah dipakai repo (kalau belum ada, Vitest). Gunakan database test terpisah, bukan database dev.

---

## 9. Kontrak Agent

### Target State

Saat agent selesai, hal berikut harus ada dan terverifikasi:

- `floors.status` ada, migrasi `floor_status` ter-apply di database lokal, 83 lantai awal bernilai `true`, `prisma validate` lolos.
- Enam entitas bisa di-list, dibuat, diubah, dan diaktif/nonaktifkan oleh Admin lewat route di bagian 6.
- `DELETE /api/master/:entity/:id` mengembalikan 405 untuk semua entitas.
- Chief, BM, dan Supervisor bisa membaca (BM dan Supervisor hanya gedungnya). Mereka mendapat 403 pada semua route tulis.
- `GET /api/lookups/:entity` bisa dipanggil semua role, selalu terfilter scope gedung, dan mendukung `include`.
- Semua aturan bagian 3 ditegakkan di `lib/master/service.ts` dan semua test di bagian 8 langkah 3 lulus.
- Setiap mutasi menghasilkan baris `audit_logs` dengan `before` dan `after`.
- Halaman `/master-data` dengan enam tab, tombol tulis hanya muncul untuk Admin.
- `npx tsc --noEmit`, lint, test, dan `build` lulus (sesuaikan dengan `scripts` di `package.json`).
- Tidak ada dependency baru di `package.json`.

### Allowed Actions

- Membuat dan mengubah hanya file di daftar bagian 5, ditambah file test-nya.
- Menambahkan **satu** kolom `status Boolean @default(true)` pada model `Floor` di `prisma/schema.prisma`.
- Menjalankan `npx prisma migrate dev --name floor_status` dan `npx prisma generate` pada **database lokal**.
- Menjalankan `prisma validate`, `tsc --noEmit`, lint, test, dan `build`.
- Menjalankan `npm install` / `npm ci` hanya untuk paket yang **sudah tercantum di `package.json`**.
- Membaca seluruh isi repo, termasuk `prisma/seed.ts` dan `prisma/import-assets.ts`.
- Menjalankan query baca-saja ke database lokal, dan menulis data uji ke database test terpisah.
- Mengubah `lib/permissions.ts` dan `lib/api.ts` hanya dengan menambah, bukan mengubah perilaku yang sudah ada.
- Mengekstrak penulisan audit ke `lib/audit.ts` jika di User Management masih berada di `service.ts`.

### Forbidden Actions

- Menginstal atau menambah paket apa pun di luar `package.json`. Termasuk library CRUD generik, form builder, ORM tambahan, atau library cache.
- Mengubah model Prisma selain `Floor.status`. Termasuk rename `status`/`is_active`, menambah index, atau menyentuh relasi.
- Mengedit migrasi yang sudah ada, atau folder `generated/` secara manual.
- Menjalankan `prisma migrate reset`, `prisma db push`, `prisma migrate deploy`, atau perintah apa pun terhadap database selain lokal/test. Memakai `DATABASE_URL` yang bukan lokal.
- Menghapus atau menimpa data. Menulis `DELETE`, `deleteMany`, atau `TRUNCATE` pada tabel master di luar database test.
- Mengubah `prisma/seed.ts` atau `prisma/import-assets.ts`.
- Membuat hard delete untuk master, atau melonggarkan `DELETE` dari 405.
- Membuat tabel atau fitur prioritas, SLA, vendor, template checklist, atau batas approval.
- Mengubah `buildingId` pada floor atau `floorId` pada room, termasuk lewat jalur "pindahkan".
- Melakukan cascade nonaktif ke kolom anak.
- Menaruh pengecekan izin atau scope hanya di UI atau `proxy.ts`.
- Memakai nilai `:entity` dari URL sebagai nama model Prisma secara langsung.
- Mengembalikan objek Prisma mentah atau pesan error Prisma ke klien.
- Memakai `any`, `@ts-ignore`, `@ts-expect-error`, atau mematikan aturan lint untuk meloloskan build atau test.
- Melonggarkan, menghapus, atau melewati test agar lulus.
- Membaca, mencetak, atau menyalin isi `.env` ke output, log, atau commit.
- Melakukan `git push`, commit langsung ke `main`, atau `--no-verify`.
- Mengakses jaringan di luar yang dibutuhkan `npm install`.
- Mengerjakan modul lain (Asset, WO, Inventory) di PR ini. Kontrak di bagian 7 hanya dicatat, tidak diimplementasikan.

---

## 10. Yang sengaja dilewati

- Impor massal master lewat API atau UI.
- Hard delete, cascade nonaktif, dan fitur "pindahkan lantai/ruang ke induk lain".
- Cache sisi server untuk lookup. Datanya kecil (8 gedung, 83 lantai, 537 ruang) dan bergantung pada user.
- Index tambahan dan pembersihan index redundan (ERD catatan 3 dan 4).
- Halaman audit khusus master.

## 11. Risiko

- **Perubahan skema pada tabel berisi data:** `floors.status` menambah kolom dengan default. Aman untuk 83 baris, tapi cadangkan database sebelum menjalankannya di lingkungan selain lokal.
- **Pola kode:** kalau kode seed tidak cocok dengan pola di aturan 2, validasi create bisa lebih ketat dari data yang ada. Periksa `seed.ts` dulu.
- **`room_name` unik per lantai, `room_code` tidak unik.** Dua ruang bisa memiliki `room_code` sama. Itu perilaku ERD saat ini, jangan diubah di sini.
- **Cek duplikat tanpa membedakan huruf** dilakukan di aplikasi, jadi dua request bersamaan masih bisa lolos dengan huruf berbeda. Risiko kecil untuk 1–2 Admin. Kalau perlu penjagaan penuh, tambahkan unique index `lower(room_name)` lewat migrasi SQL manual.
- **`equipment_family` teks bebas.** Salah ketik membuat family baru yang nanti memengaruhi template PM dan kompatibilitas part. UI memberi saran, tapi tidak ada constraint.
- **Ketergantungan ke User Management.** Jika auth belum selesai, hanya langkah 1 dan 3 (service dengan `actor` yang di-stub di test) yang bisa dikerjakan.
