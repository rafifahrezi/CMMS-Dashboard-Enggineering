# Rencana Implementasi: Asset Management (`/assets`) — Engineer.PU

Fitur 1 dari `SCOPE-PER-FITUR.md`. Stack: Next.js 16 (App Router), React 19, Prisma 7, PostgreSQL.
Dibangun di atas `USER-MANAGEMENT-PLAN.md` dan `master-data-plan.md`, dan menggantikan bagian yang bentrok di `Plan-asset.md`.

**Prasyarat (blocker):**
1. User Management langkah 1–3 selesai: `requireUser()`, `can()`, `buildingIds()`, `lib/permissions.ts`, `lib/audit.ts`, `lib/api.ts`, tabel `users` dan `audit_logs`.
2. Kolom `floors.status` dari Master Data langkah 1 sudah ada. Pengecekan "lantai aktif" di bawah membutuhkannya. Jangan membuat migrasi kedua untuk kolom yang sama.

Repo belum diperiksa. Cek dulu `prisma/import-assets.ts` untuk konvensi `asset_code`, dan apakah `zod`, `qrcode`, serta test runner sudah ada di `package.json`.

---

## 1. Perbandingan dengan Plan-asset.md

### Dipertahankan (sudah best practice)

Izin disimpan di kode, bukan tabel. FK komposit untuk menjaga konsistensi lokasi. Query cek data sebelum migrasi. Aset di luar scope dibalas **404**, bukan 403. `.strict()` pada skema update sebagai cara membuat `asset_code` dan `status` immutable. Status berubah lewat endpoint terpisah dengan `reason` wajib. Perubahan data dan audit dalam satu transaksi. `asset_code` di URL, bukan `id`. QR hanya berisi URL. Pengamanan CSV terhadap formula injection. Tidak ada DELETE. Pengecekan `grep` bahwa tidak ada query aset di luar service.

### Diubah

| # | Plan-asset.md | Keputusan di sini | Alasan |
|---|---|---|---|
| 1 | Mendefinisikan sendiri `User`, `UserBuilding`, `AuditLog` | **Pakai tabel dari User Management** | Skemanya bentrok: `active Boolean` vs `status` enum, `userId` vs `actorId`, `entityId String` vs `Int`, `BigInt` vs `Int`. Dua definisi tidak bisa hidup bersama. |
| 2 | `lib/authz.ts` dengan `PERM` dan `assetScope` | Aksi `asset:*` masuk **`lib/permissions.ts`**. `assetScope()` di `lib/assets/scope.ts` memakai `buildingIds()` dan `ALL_SCOPE_ROLES` dari `dal.ts` | Satu sumber matriks izin untuk seluruh aplikasi. |
| 3 | "Prisma tidak perlu tahu constraint ini" | **Wajib diverifikasi.** Setelah migrasi SQL, jalankan `prisma migrate dev` dan pastikan tidak ada SQL `DROP CONSTRAINT` yang dihasilkan (bagian 3.3) | Prisma membandingkan schema dengan database. Unique dan FK yang tidak ada di `schema.prisma` berisiko dibuang di migrasi berikutnya. Saya menandai ini "berisiko", belum terbukti di repo Anda, jadi ada langkah verifikasinya. |
| 4 | Konsistensi lokasi dijaga di DB **sebagai pengganti** validasi aplikasi | **Keduanya.** Aplikasi memberi pesan per-field, DB menjadi jaring pengaman | Error `P2003` generik ("lokasi tidak valid") tidak memberi tahu user field mana yang salah. SCOPE juga meminta validasi di aplikasi. |
| 5 | Chief langsung RETIRED, usulan Supervisor "fase tambahan" | **Usulan pensiun dibuat sekarang**, dengan tiga kolom di `assets`, tanpa tabel baru | SCOPE menulis "→ RETIRED: Chief **approve**". Approve butuh sesuatu yang diajukan. |
| 6 | Petugas: baca semua aset di gedungnya | Petugas hanya **detail lewat kode atau QR** di gedungnya. Tanpa list, cari, export | SCOPE: "aset di WO miliknya, scan QR". Ini yang paling mendekati sebelum WO ada, dan berprinsip hak akses minimal. |
| 7 | "Blokir master nonaktif di API" dilewati, UI sudah menyaring | **Ditegakkan di service** | Kontrak di `master-data-plan.md` bagian 7. Penyaringan hanya di UI bisa dilewati dengan request langsung. |
| 8 | Optimistic locking dilewati ("yang terakhir menang") | `PATCH` wajib membawa `updatedAt`. Ubah status memakai precondition `status` | Murah (satu `updateMany`) dan mencegah edit bersamaan menimpa diam-diam. Pola sama dengan Master Data. |
| 9 | Supervisor boleh memindah aset ke gedung lain asal dua-duanya dalam scope | Pindah **gedung** hanya Admin dan Chief. Supervisor boleh pindah lantai/ruang dalam gedung yang sama | Pindah gedung mengubah scope, dan nanti WO menyimpan snapshot `building_id`. Operasi langka dan berdampak besar. |
| 10 | Validasi zod → 400, `POST /status`, `HttpError` | Zod → **422**, `PATCH /status`, kelas error dari `lib/api.ts` | Konsisten dengan dua rencana sebelumnya. |
| 11 | Seed 5 user uji di Fase 0 | Hanya untuk database **dev/test**. Seed production tetap hanya Admin pertama | Akun uji di production adalah lubang. |
| 12 | Tab Riwayat dari `audit_logs` tanpa aturan izin | Endpoint `GET /assets/:code/history` dengan izin sendiri. Tanpa IP dan user agent | Log audit global hanya untuk Admin. Riwayat per aset boleh dibaca role yang bisa melihat aset, kecuali Petugas. |

### Ditambahkan (tidak ada di Plan-asset.md)

- Cek karakter dan duplikasi `asset_code` yang sudah ada sebelum menentukan aturan format (bagian 3.1). Kata cadangan `new`, `export`, `labels`, `edit` ditolak sebagai kode karena bentrok dengan route.
- Kolom `createdById`, `updatedById`, `retiredAt`, plus tiga kolom usulan pensiun.
- Pengecekan induk lokasi: gedung, lantai, dan ruang harus aktif secara efektif (induknya ikut aktif).
- Irisan filter dan scope: filter `buildingId` di luar scope menghasilkan daftar kosong, bukan error.
- Whitelist kolom `sort`, urutan stabil dengan `id` sebagai pembeda.
- `SELECTABLE_STATUSES` sebagai kontrak untuk modul WR/WO/PM.
- Proteksi open-redirect untuk `next` setelah login lewat QR.
- Batas export 10.000 baris ditolak (422) alih-alih dipotong diam-diam.
- Verifikasi bahwa `import-assets.ts` tetap berjalan setelah FK komposit, tanpa mengubah script itu.
- Larangan agen memperbaiki data lokasi yang salah secara otomatis (bagian 9).

---

## 2. Matriks izin

| Aksi (`lib/permissions.ts`) | Admin | Chief | BM | Supervisor | Petugas |
|---|---|---|---|---|---|
| `asset:list` (list, cari, filter) | ✅ semua | ✅ semua | ✅ gedungnya | ✅ gedungnya | ❌ |
| `asset:read` (detail lewat kode/QR) | ✅ | ✅ | ✅ | ✅ | ✅ gedungnya |
| `asset:write` (buat, ubah) | ✅ | ✅ | ❌ | ✅ gedungnya | ❌ |
| `asset:relocate-building` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `asset:oos` (ACTIVE ↔ OUT_OF_SERVICE) | ✅ | ✅ | ❌ | ✅ | ❌ |
| `asset:retire-request` | ✅ | — | ❌ | ✅ | ❌ |
| `asset:retire` (setujui, tolak usulan) | ❌ | ✅ | ❌ | ❌ | ❌ |
| `asset:export` | ✅ | ✅ | ✅ | ❌ | ❌ |
| `asset:label` (cetak QR) | ✅ | ✅ | ❌ | ✅ | ❌ |
| `asset:history` | ✅ | ✅ | ✅ | ✅ | ❌ |

Catatan:
- **Admin tidak bisa RETIRED.** Retire adalah persetujuan, dan Admin tidak ikut menyetujui (pemisahan tugas). Keputusan ini berasal dari `Plan-asset.md` dan dipertahankan. Admin boleh mengusulkan.
- Chief tidak perlu mengusulkan, ia langsung menyetujui.
- "Tim" = gedung yang ditetapkan lewat `user_buildings`. `user_families` ditunda.
- Import massal tetap lewat CLI `import-assets.ts` yang dijalankan Admin di server. Tidak ada route API import.

---

## 3. Skema dan migrasi

### 3.1 Cek data dulu (hanya SELECT)

```sql
-- (a) Lokasi tidak konsisten. Hasilnya harus kosong sebelum FK komposit dipasang.
SELECT a.id, a.asset_code, a.building_id, f.building_id AS floor_building, a.floor_id, r.floor_id AS room_floor
FROM assets a
JOIN floors f ON f.id = a.floor_id
LEFT JOIN rooms r ON r.id = a.room_id
WHERE f.building_id <> a.building_id
   OR (r.id IS NOT NULL AND r.floor_id <> a.floor_id);

-- (b) Karakter di luar huruf, angka, titik, garis bawah, strip. Menentukan pola kode.
SELECT DISTINCT regexp_replace(asset_code, '[A-Za-z0-9._-]', '', 'g') AS odd_chars
FROM assets WHERE asset_code ~ '[^A-Za-z0-9._-]';

-- (c) Kode kembar jika huruf besar/kecil diabaikan.
SELECT upper(asset_code), count(*) FROM assets GROUP BY 1 HAVING count(*) > 1;

-- (d) Kode yang bentrok dengan route.
SELECT asset_code FROM assets WHERE lower(asset_code) IN ('new','export','labels','edit');
```

- Jika (a) ada isinya: **laporkan daftarnya ke user dan berhenti.** Sisi mana yang benar (gedung atau lantai) adalah keputusan manusia. Jangan di-`UPDATE` otomatis.
- Jika (b) kosong, pola kode baru: `^[A-Za-z0-9][A-Za-z0-9._-]*$`, maksimum 50 karakter. Jika ada karakter lain (mis. `/` atau spasi), kode lama tetap valid dan **tidak divalidasi saat dibaca**. Semua URL dan QR memakai `encodeURIComponent`.
- Jika (c) kosong, pakai trim dan cek duplikat tanpa membedakan huruf. Casing mengikuti konvensi yang ada (kalau semua huruf besar, ubah kode baru ke huruf besar).
- Jika (d) ada isinya, laporkan. Jangan diubah.

### 3.2 Perubahan `schema.prisma`

```prisma
model Asset {
  // ...kolom yang sudah ada...
  createdById         Int?      @map("created_by_id")          // null untuk data impor lama
  updatedById         Int?      @map("updated_by_id")
  retiredAt           DateTime? @map("retired_at")
  retireRequestedById Int?      @map("retire_requested_by_id") // usulan pensiun, ketiganya terisi bersama
  retireRequestedAt   DateTime? @map("retire_requested_at")
  retireRequestReason String?   @map("retire_request_reason")

  createdBy         User? @relation("AssetCreatedBy",   fields: [createdById],         references: [id], onDelete: Restrict)
  updatedBy         User? @relation("AssetUpdatedBy",   fields: [updatedById],         references: [id], onDelete: Restrict)
  retireRequestedBy User? @relation("AssetRetireReqBy", fields: [retireRequestedById], references: [id], onDelete: Restrict)

  @@index([buildingId, status])   // ERD catatan 4; dipakai semua query scope + filter status
}

model Floor { /* ... */ @@unique([id, buildingId]) }
model Room  { /* ... */ @@unique([id, floorId]) }
```

Tambahkan relasi balik yang diwajibkan Prisma pada model `User`. Jangan ubah hal lain pada `User`.

### 3.3 Migrasi FK komposit (SQL manual)

Buat dengan `prisma migrate dev --create-only`, lalu isi:

```sql
ALTER TABLE assets ADD CONSTRAINT assets_floor_building_fk
  FOREIGN KEY (floor_id, building_id) REFERENCES floors (id, building_id);
ALTER TABLE assets ADD CONSTRAINT assets_room_floor_fk
  FOREIGN KEY (room_id, floor_id) REFERENCES rooms (id, floor_id);
```

- `@@unique` pada `Floor` dan `Room` ditulis di `schema.prisma` (bagian 3.2), jadi Prisma yang membuat constraint uniknya.
- Biarkan aksi `ON UPDATE`/`ON DELETE` default (tanpa CASCADE). Memindah lantai ke gedung lain jadi ditolak database, sejalan dengan aturan "induk immutable" di Master Data.
- `room_id` nullable tetap aman: FK komposit tidak dicek bila salah satu kolomnya NULL.
- **Verifikasi wajib:** setelah migrasi, jalankan `npx prisma migrate dev` sekali lagi (atau `prisma migrate diff`). Jika Prisma menghasilkan SQL yang membuang dua FK itu, **hentikan dan laporkan**. Jangan menambah relasi komposit sembarangan di schema tanpa persetujuan, karena relasi komposit dengan kolom campuran nullable/non-null tidak selalu bisa dimodelkan.
- Error `P2003` ditangkap sebagai cadangan dan dipetakan ke 422 `INVALID_LOCATION`.

---

## 4. Arsitektur

```
lib/permissions.ts                         + aksi asset:* (bagian 2)
lib/assets/rules.ts                        NEXT_STATUS, SELECTABLE_STATUSES, RESERVED_CODES, normalizeCode()
lib/assets/scope.ts                        assetScope(user), assertBuildingInScope(user, id)
lib/assets/schemas.ts                      zod: create, update, status, list query, retire-request
lib/assets/service.ts                      SEMUA akses tabel assets + aturan + audit
lib/assets/csv.ts                          toCsv(), escapeCell()
lib/auth/safe-next.ts                      safeNext(value): string   (hanya jalur relatif internal)
app/api/assets/route.ts                    GET list, POST create
app/api/assets/export/route.ts             GET
app/api/assets/[code]/route.ts             GET, PATCH, DELETE (405)
app/api/assets/[code]/status/route.ts      PATCH
app/api/assets/[code]/retire-request/route.ts   POST, DELETE
app/api/assets/[code]/history/route.ts     GET
app/assets/page.tsx                        list
app/assets/new/page.tsx
app/assets/[code]/page.tsx                 detail (tab Info, Riwayat)
app/assets/[code]/edit/page.tsx
app/assets/labels/page.tsx                 cetak QR
```

### 4.1 Instruksi spesifik per file

**`lib/permissions.ts`**
- Tambahkan aksi dan peta role persis seperti bagian 2. Jangan mengubah aksi yang sudah ada.

**`lib/assets/rules.ts`**
- `NEXT_STATUS`: `ACTIVE → [OUT_OF_SERVICE, RETIRED]`, `OUT_OF_SERVICE → [ACTIVE, RETIRED]`, `RETIRED → []`.
- `SELECTABLE_STATUSES = ["ACTIVE", "OUT_OF_SERVICE"]`. Diekspor untuk modul WR dan WO. Modul PM hanya menerima `ACTIVE`. Modul lain **tidak boleh** menulis ulang daftar ini.
- `RESERVED_CODES = ["new", "export", "labels", "edit"]` (dibandingkan tanpa membedakan huruf).
- `normalizeCode()`: trim, ikuti konvensi casing dari hasil cek 3.1(c).

**`lib/assets/scope.ts`**
- `assetScope(user)`: `{}` untuk role di `ALL_SCOPE_ROLES`, selain itu `{ buildingId: { in: await buildingIds(user) } }`. Daftar kosong berarti tidak ada hasil (gagal tertutup).
- `buildingIds()` adalah fungsi async dari `dal.ts`. Selalu di-`await`.
- Jangan pernah mengambil daftar gedung dari body, query, atau header.
- Semua query memakai `where: { AND: [assetScope(user), filter] }`. Jangan menggabung dengan spread sehingga filter klien bisa menimpa scope.

**`lib/assets/schemas.ts`**
- Semua skema `.strict()`.
- `createSchema`: `assetCode`, `assetName`, `noAsset?`, `equipmentTypeId`, `categoryId`, `divisionId`, `buildingId`, `floorId`, `roomId?`, `description?`, `manufacturer?`, `model?`, `serialNumber?`, `installationDate?`. Semua string di-trim dengan batas panjang (`assetName` ≤ 200, `description` ≤ 2000, lainnya ≤ 100). `installationDate` tidak boleh di masa depan. **Tidak ada `status`.**
- `updateSchema`: semua field di atas **kecuali `assetCode`**, ditambah `updatedAt` wajib. `status` tidak ada, sehingga ditolak 422.
- `statusSchema`: `{ to: "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED", reason: string (min 5, max 500) }`.
- `listQuery`: `q` (≤ 100), `buildingId`, `floorId`, `roomId`, `categoryId`, `typeId`, `status`, `pendingRetire`, `sort` ∈ `assetCode | assetName | noAsset | installationDate | status`, `order`, `page`, `pageSize` (default 20, **maksimum 100**).

**`lib/assets/service.ts`**
- Ini **satu-satunya** file di `app/` dan `lib/` yang boleh menyentuh `prisma.asset` atau `tx.asset`.
- Setiap fungsi menerima `actor` sebagai argumen pertama dan memanggil `assertCan(actor, aksi)` di baris pertama.
- Fungsi tulis berjalan di `prisma.$transaction` dan menulis audit lewat `lib/audit.ts` di transaksi yang sama.
- Mapper error di satu tempat: `P2002` → 409 `DUPLICATE_CODE`, `P2003` → 422 `INVALID_LOCATION`. Jangan bocorkan pesan Prisma.
- Detail dan semua operasi per kode memakai `findFirst({ where: { AND: [{ assetCode }, assetScope(actor)] } })`. Kosong → `NotFoundError` (404).
- Respons memakai DTO dengan `select` eksplisit: kolom aset, nama gedung/lantai/ruang/kategori/tipe/divisi (satu query dengan relasi, tanpa N+1), nama pembuat. Jangan mengembalikan objek Prisma mentah. List tidak memuat `description`.
- Detail aset untuk Petugas: hanya jika aset ada di gedungnya, dan tanpa field audit (`createdBy`, usulan pensiun).

**`createAsset`**
1. Cek `assetCode`: format, bukan kata cadangan, bukan duplikat tanpa membedakan huruf (cek aplikasi, lalu `P2002` sebagai cadangan).
2. `buildingId` harus ada di scope pembuat (Admin dan Chief bebas).
3. Muat enam master dalam satu `Promise.all`. Semuanya harus ada **dan aktif**. Ruang aktif hanya jika ruang, lantai, dan gedungnya aktif.
4. Lantai harus milik gedung, ruang harus milik lantai. Balas 422 dengan nama field yang salah (`floorId` atau `roomId`).
5. Simpan dengan `status = ACTIVE`, `createdById = actor.id`, `updatedById = actor.id`. Status dari klien tidak ada di skema.
6. Audit `ASSET_CREATE` dengan `after` = field yang disimpan.

**`updateAsset`**
1. Muat aset dalam scope. `RETIRED` → 409 `READ_ONLY`.
2. Hitung selisih antara body dan data saat ini. Tidak ada selisih → kembalikan aset apa adanya, tanpa audit.
3. Perubahan `buildingId` butuh `asset:relocate-building`. Gedung baru harus ada di scope aktor.
4. Jika lokasi berubah, validasi ulang konsistensi dengan nilai gabungan (lama + baru). Master yang **berubah** harus aktif. Nilai yang tidak berubah dibiarkan, meski masternya sudah nonaktif.
5. `updateMany({ where: { id, updatedAt: body.updatedAt }, data })`. Jika `count === 0` → 409 `STALE`.
6. Audit `ASSET_UPDATE` dengan `before` dan `after` hanya berisi field yang berubah.

**`changeStatus`**
1. Pilih aksi: `to === RETIRED` → `asset:retire`, selain itu `asset:oos`.
2. Muat aset dalam scope. Periksa `NEXT_STATUS[status]` memuat `to`, jika tidak 409.
3. `updateMany({ where: { id, status: statusSaatDibaca }, data })`. `count === 0` → 409 `STALE`.
4. Saat `RETIRED`: isi `retiredAt`, kosongkan tiga kolom usulan. Saat kembali `ACTIVE`: `retiredAt` tetap `null`.
5. Audit `ASSET_STATUS` dengan `{ status }` sebelum dan sesudah, dan `reason`.
6. Titik kait untuk nanti: pensiun harus ditolak jika aset punya WO terbuka atau jadwal PM aktif. Beri komentar `TODO(WO/PM)` di satu tempat, jangan mengarang tabelnya.

**`requestRetire` / `resolveRetire`**
- `requestRetire`: izin `asset:retire-request`. Aset harus `ACTIVE` atau `OUT_OF_SERVICE`, dan belum punya usulan (409). Isi tiga kolom, audit `ASSET_RETIRE_REQUEST`.
- `resolveRetire` (DELETE): Chief boleh menolak (alasan wajib), pengusul boleh membatalkan. Kosongkan tiga kolom, audit `ASSET_RETIRE_REJECT` atau `ASSET_RETIRE_CANCEL`.
- Persetujuan = Chief memanggil `changeStatus(..., "RETIRED")`. Usulan tidak wajib ada, Chief juga boleh langsung.

**`listAssets`**
- Pagination di server, `count` dan `findMany` lewat `Promise.all`.
- Pencarian `q`: `contains` tanpa membedakan huruf pada `assetCode`, `noAsset`, `assetName`. Index biasa tidak membantu `contains`, tapi untuk 1.247 baris ini cepat. Jangan menambah index trigram sekarang.
- Urutan: kolom `sort` dari whitelist, lalu `id` sebagai pembeda agar halaman stabil.
- Filter yang menyebut gedung di luar scope menghasilkan daftar kosong (irisan), bukan error.

**`exportRows`**
- Memakai filter dan scope yang sama dengan list. Lebih dari **10.000** baris → 422 "persempit filter". Jangan dipotong diam-diam.
- Tulis audit `ASSET_EXPORT` (`after`: filter dan `rowCount`, `entityId` null) **sebelum** mengembalikan file. Jika audit gagal, file tidak dikembalikan.

**`history`**
- Membaca `audit_logs` dengan `entityType = "assets"` dan `entityId = asset.id`, setelah aset lolos cek scope.
- Kembalikan: aksi, nama aktor, waktu, `before`/`after`. **Jangan** kembalikan `ip` dan `userAgent`. Paginasi, maksimum 50.

**`lib/assets/csv.ts`**
- Tulis sendiri `escapeCell()` (kurang dari 15 baris). Jangan menambah library CSV.
- Sel yang diawali `=`, `+`, `-`, `@`, tab, atau CR diberi awalan `'`. Sel yang berisi koma, kutip, atau baris baru dibungkus kutip dan kutipnya digandakan.
- Awali file dengan BOM UTF-8. Baris dipisah `\r\n`.
- Kolom: `asset_code, no_asset, asset_name, building, floor, room, category, equipment_type, equipment_family, division, status, manufacturer, model, serial_number, installation_date` (tanggal `YYYY-MM-DD`).

**`app/api/assets/**/route.ts`**
- Di Next 16, `params` adalah `Promise`: `const { code } = await params`. Terapkan `decodeURIComponent` hanya jika framework belum men-decode.
- Pola: `parse zod → requireUser() → service → Response.json()`. Tanpa logika bisnis.
- Route mutasi memeriksa header `Origin` sama dengan host.
- `DELETE` pada `[code]/route.ts` selalu 405 dengan header `Allow: GET, PATCH`.
- Export: `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="assets-YYYYMMDD.csv"`, `Cache-Control: no-store`.

**`lib/auth/safe-next.ts`**
- `safeNext(v)` mengembalikan `v` hanya jika diawali `/`, tidak diawali `//`, dan tidak mengandung `\`. Selain itu `/`.
- Dipakai oleh halaman login saat membaca parameter `next`. Ini mencegah open redirect dari tautan QR palsu. Perubahan di login cukup satu baris.

**QR dan label (`app/assets/labels/page.tsx`)**
- Isi QR: `new URL("/assets/" + encodeURIComponent(code), process.env.APP_URL)`. `APP_URL` wajib ada di env, gagal cepat bila kosong.
- Render SVG di server dengan `qrcode` (`toString({ type: "svg", errorCorrectionLevel: "M" })`). Tidak ada route API untuk QR.
- Parameter `?codes=A,B,C`, maksimum **100** kode. Kode di luar scope dilewati, tampilkan jumlah yang dilewati.
- Label dicetak dengan CSS `@media print`. Satu label berisi QR, `asset_code`, dan nama aset. Tidak ada data lain.

**UI (`app/assets/**`)**
- Server Component memanggil `service` langsung untuk membaca. Mutasi lewat route.
- Filter disimpan di URL (`searchParams`, juga `Promise` di Next 16). Pencarian menunggu minimal 2 karakter dan di-debounce.
- Dropdown berantai gedung → lantai → ruang memakai `GET /api/lookups/:entity?parentId=` dari Master Data. Tanpa menarik semua ruang sekaligus. Saat edit, kirim `include=<id lama>` agar nilai nonaktif tetap tampil.
- Tombol disembunyikan lewat `can()` hanya untuk kenyamanan. Server tetap menolak.
- Aset `RETIRED`: tanpa tombol edit, tanpa tombol status. Aset dengan usulan pensiun menampilkan banner untuk Chief (setujui, tolak) dan pengusul (batalkan).
- Form memakai skema zod yang sama dengan API. Form edit menyimpan `updatedAt` dan menampilkan pesan "data sudah diubah orang lain, muat ulang" saat 409 `STALE`.

---

## 5. Daftar route (REST)

Prefix `/api`. Sukses: `{ "data": ... }`. Daftar: `{ "data": [...], "page", "pageSize", "total" }`. Error: `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Izin | Fungsi |
|---|---|---|---|
| GET | `/api/assets` | `asset:list` | List. Query: `q`, `buildingId`, `floorId`, `roomId`, `categoryId`, `typeId`, `status`, `pendingRetire`, `sort`, `order`, `page`, `pageSize`. |
| POST | `/api/assets` | `asset:write` | Buat. Status awal selalu `ACTIVE`. |
| GET | `/api/assets/export` | `asset:export` | CSV dengan filter list. |
| GET | `/api/assets/:code` | `asset:read` | Detail. Di luar scope → 404. |
| PATCH | `/api/assets/:code` | `asset:write` | Ubah. Wajib `updatedAt`. |
| PATCH | `/api/assets/:code/status` | `asset:oos` atau `asset:retire` | Body `{ to, reason }`. |
| POST | `/api/assets/:code/retire-request` | `asset:retire-request` | Body `{ reason }`. |
| DELETE | `/api/assets/:code/retire-request` | Chief (tolak) atau pengusul (batal) | Body `{ reason }`, wajib jika Chief menolak. |
| GET | `/api/assets/:code/history` | `asset:history` | Riwayat dari audit. |
| DELETE | `/api/assets/:code` | — | **Selalu 405.** Tidak ada hard delete. |

Tidak ada `PUT`. Tidak ada route import.

### Kode status

| Status | Kapan |
|---|---|
| 200 / 201 | Sukses / dibuat |
| 401 | Tidak login atau sesi habis |
| 403 | Login tapi tanpa izin untuk aksi itu (aset ada di scope-nya, mis. Supervisor mencoba RETIRED) |
| 404 | Aset tidak ada **atau di luar scope** |
| 405 | `DELETE /api/assets/:code` |
| 409 | `READ_ONLY` (RETIRED), transisi status tidak sah, `STALE`, `DUPLICATE_CODE`, usulan pensiun sudah ada |
| 422 | Gagal zod (termasuk field tak dikenal), `INVALID_LOCATION`, master nonaktif, export melebihi batas |

---

## 6. Urutan kerja

0. **Prasyarat.** User Management langkah 1–3 dan `floors.status`. *Selesai kalau:* `requireUser()` bekerja dan kolom `floors.status` ada.
1. **Cek data + migrasi.** Jalankan query 3.1 pada salinan data. *Selesai kalau:* query (a) kosong, migrasi kolom dan FK komposit lolos, `migrate dev` kedua tidak membuang constraint, dan `import-assets.ts` tetap sukses di database test.
2. **Izin + scope + service baca + route GET.** *Selesai kalau:* Supervisor gedung A mendapat 404 untuk aset gedung B, Petugas mendapat 403 di `GET /api/assets`.
3. **Service tulis + route tulis.** *Selesai kalau:* semua aturan status, lokasi, dan master nonaktif tertolak dengan kode yang tepat.
4. **Export + label QR + `safe-next`.**
5. **UI.**
6. **Nanti** (setelah modul lain ada): import lewat UI dengan dry-run, tab Riwayat PM dan WO, scope Petugas berbasis WO, titik kait pensiun terhadap WO/PM terbuka, scope per `equipment_family`.

---

## 7. Pengujian

Pakai runner yang sudah ada di repo (kalau belum, Vitest), dan **database test terpisah**. Wajib lulus:

**Scope dan izin**
1. Supervisor gedung A membaca, mengubah, atau mengubah status aset gedung B → **404**.
2. Supervisor membuat aset di gedung di luar scope → **404/403 sesuai aturan service** (konsisten dan terdokumentasi, bukan 500).
3. Filter `buildingId` di luar scope pada list → daftar kosong.
4. Petugas: `GET /api/assets` → 403. `GET /api/assets/:code` di gedungnya → 200 tanpa field audit. Di gedung lain → 404.
5. BM: list dan export hanya berisi gedungnya, tombol tulis ditolak 403.

**Lokasi dan master**
6. Lantai dari gedung lain, atau ruang dari lantai lain → 422 dengan nama field (pesan dari aplikasi).
7. `INSERT` langsung via SQL dengan lantai/gedung tidak cocok → ditolak database (FK komposit).
8. Aset baru dengan master nonaktif (gedung, lantai, ruang, kategori, tipe, divisi) → 422. Ruang aktif tapi lantainya nonaktif → 422.
9. Edit aset yang masternya sudah nonaktif tanpa mengubah field itu → berhasil.

**Aturan tulis**
10. `POST` dengan `status` atau `PATCH` dengan `assetCode` atau `status` → 422.
11. `assetCode` kembar (termasuk beda huruf) → 409. Kata cadangan (`new`, `export`, `labels`, `edit`) → 422.
12. `PATCH` pada aset `RETIRED` → 409. `DELETE /api/assets/:code` → 405.
13. `PATCH` dengan `updatedAt` usang → 409 `STALE`. Dua `changeStatus` bersamaan → satu berhasil, satu 409.
14. Supervisor mengubah `buildingId` → 403. Chief → berhasil.

**Status dan pensiun**
15. Supervisor ke `RETIRED` → 403. Admin ke `RETIRED` → 403. Chief `RETIRED` lalu `ACTIVE` → 409.
16. Alur usulan: Supervisor usul → Chief setujui (usulan terhapus, `retiredAt` terisi). Usulan kedua pada aset yang sama → 409. Chief tolak tanpa alasan → 422.

**Export, QR, audit**
17. Sel yang diawali `=`, `+`, `-`, `@` diberi awalan `'`. File diawali BOM. Lebih dari 10.000 baris → 422.
18. Export menulis baris `ASSET_EXPORT`. Jika audit gagal, tidak ada file.
19. `safeNext("//evil.com")`, `safeNext("https://evil.com")`, `safeNext("/\\evil")` → `/`. `safeNext("/assets/AC-01")` → tetap.
20. Setiap mutasi menghasilkan baris audit. Audit yang gagal membatalkan perubahan. `GET .../history` tidak mengembalikan `ip` dan `userAgent`.

---

## 8. Definition of Done

- [ ] Semua 20 tes di atas hijau, ditambah `tsc --noEmit`, lint, dan `build`.
- [ ] `grep -rnE "prisma\.asset\.|tx\.asset\." app lib --include=*.ts --include=*.tsx | grep -v "^lib/assets/"` tidak menghasilkan apa pun. Modul lain nanti memanggil fungsi di `lib/assets/`, bukan Prisma langsung.
- [ ] Tidak ada `$queryRaw` atau `$queryRawUnsafe` yang menyentuh `assets` di luar `lib/assets/`.
- [ ] Tidak ada jalur hard delete aset.
- [ ] `prisma migrate dev` kedua kali tidak menghasilkan perubahan, dan FK komposit tetap ada.
- [ ] `import-assets.ts` berhasil dijalankan pada database test setelah migrasi (tanpa mengubah script).

---

## 9. Kontrak Agent

### Target State

Saat agent selesai, hal berikut harus ada dan terverifikasi:

- Kolom baru di `assets` (`created_by_id`, `updated_by_id`, `retired_at`, tiga kolom usulan pensiun), index `(building_id, status)`, `@@unique` pada `Floor` dan `Room`, dan dua FK komposit. Migrasi ter-apply di database lokal dan tidak ada drift.
- Semua route di bagian 5 ada dengan kode status sesuai tabel. `DELETE /api/assets/:code` selalu 405.
- Matriks izin bagian 2 berlaku untuk lima role, ditegakkan di `lib/assets/service.ts`.
- Semua akses `prisma.asset` / `tx.asset` hanya di `lib/assets/`.
- Alur status, usulan pensiun, pengecekan lokasi, pengecekan master aktif, dan kontrol `updatedAt` bekerja sesuai bagian 4.
- Export CSV aman dari formula injection, dibatasi 10.000 baris, dan tercatat di audit.
- Halaman `/assets`, `/assets/new`, `/assets/[code]`, `/assets/[code]/edit`, `/assets/labels` ada. QR berisi URL saja dan halaman tujuannya wajib login.
- `SELECTABLE_STATUSES` diekspor dari `lib/assets/rules.ts`.
- 20 tes bagian 7 lulus. `tsc --noEmit`, lint, dan `build` lulus (sesuaikan dengan `scripts` di `package.json`).

### Allowed Actions

- Membuat dan mengubah hanya file di daftar bagian 4, ditambah file test-nya.
- Mengubah `prisma/schema.prisma` hanya untuk: kolom dan relasi baru pada `Asset`, `@@index([buildingId, status])`, `@@unique` pada `Floor` dan `Room`, dan relasi balik pada `User`.
- Menjalankan query `SELECT` bagian 3.1 pada database lokal atau salinan data.
- Menjalankan `npx prisma migrate dev --create-only`, mengisi SQL FK komposit, lalu `npx prisma migrate dev` dan `npx prisma generate` pada **database lokal**.
- Menjalankan `prisma validate`, `tsc --noEmit`, lint, test, dan `build`.
- Menjalankan `npm install` / `npm ci` untuk paket yang **sudah tercantum di `package.json`**.
- Satu-satunya penambahan paket yang diizinkan: `qrcode` dan `@types/qrcode`. Tambahkan `zod` dan test runner **hanya jika belum ada**.
- Menambah aksi `asset:*` di `lib/permissions.ts` dan mengubah halaman login satu baris untuk memakai `safeNext()`.
- Menjalankan `import-assets.ts` terhadap database **test** untuk verifikasi.
- Membaca seluruh isi repo.

### Forbidden Actions

- Menginstal paket di luar yang diizinkan, termasuk library CSV, library QR lain, ORM tambahan, atau library tabel/state.
- Mengubah model Prisma di luar daftar yang diizinkan. Mengubah relasi atau kolom yang sudah ada, dan mengubah model `Building`, `AssetCategory`, `EquipmentType`, `Division`.
- Mengedit migrasi yang sudah ada, atau folder `generated/` secara manual.
- Menjalankan `prisma migrate reset`, `prisma db push`, `prisma migrate deploy`, atau perintah apa pun terhadap database selain lokal/test.
- **Memperbaiki data lokasi yang tidak konsisten secara otomatis** (`UPDATE`, `DELETE`, atau `deleteMany` pada `assets`, `floors`, `rooms`). Hasil query 3.1(a) hanya dilaporkan ke user.
- Menghapus atau melonggarkan FK komposit agar migrasi atau test lolos. Jika `migrate dev` ingin membuangnya, berhenti dan laporkan.
- Mengubah `prisma/import-assets.ts` atau `prisma/seed.ts`. Jika script gagal setelah migrasi, laporkan penyebabnya, jangan mengubah script.
- Membuat hard delete aset, route import, atau melonggarkan `DELETE` dari 405.
- Menulis `prisma.asset.*`, `tx.asset.*`, atau raw SQL ke `assets` di luar `lib/assets/`.
- Menaruh pengecekan izin atau scope hanya di UI, `proxy.ts`, atau di dalam route handler.
- Mengambil scope gedung, `actorId`, `createdById`, atau status awal dari body, query, header, atau cookie yang bisa diubah klien.
- Menambahkan parameter "bypass", "admin override", atau "skipScope" pada service.
- Membiarkan Admin melakukan `RETIRED`, atau Supervisor mengubah `buildingId`.
- Menghapus atau menggeser aturan `RESERVED_CODES`, validasi `updatedAt`, atau precondition status demi meloloskan test.
- Mengembalikan objek Prisma mentah, pesan error Prisma, `ip`, atau `userAgent` ke klien.
- Membuat tabel approval, tabel riwayat aset, atau tabel WO/PM. Titik kait ke WO/PM hanya berupa komentar `TODO`.
- Memakai `any`, `@ts-ignore`, `@ts-expect-error`, atau mematikan aturan lint untuk meloloskan build atau test.
- Melonggarkan, menghapus, atau melewati test agar lulus.
- Membaca, mencetak, atau menyalin isi `.env` ke output, log, atau commit.
- Melakukan `git push`, commit langsung ke `main`, atau `--no-verify`.
- Mengakses jaringan di luar yang dibutuhkan `npm install`.
- Mengerjakan modul lain (WR, WO, PM, Inventory, Report) di PR ini.

---

## 10. Yang sengaja dilewati

- Import lewat UI. CLI `import-assets.ts` cukup untuk Admin sekarang.
- Pencarian trigram, pagination berbasis cursor, dan cache server untuk list. Data baru 1.247 baris.
- Rantai persetujuan multi-tingkat untuk pensiun. Satu tingkat (Chief) sudah memenuhi SCOPE.
- Pemeriksaan pensiun terhadap WO/PM terbuka (menunggu modulnya).
- Scope per `equipment_family`.
- Koreksi aset `RETIRED` (belum ada aturan siapa yang boleh). Salah pensiun ditangani lewat keputusan terpisah.

## 11. Risiko

- **Data lokasi lama bisa tidak konsisten.** Jika query 3.1(a) mengembalikan baris, migrasi FK komposit akan gagal. Penentuan sisi yang benar ada di tangan Anda.
- **Konvensi `asset_code` belum terlihat.** Kalau ada kode berisi `/`, spasi, atau mirip kata cadangan, aturan di bagian 3.1 menyesuaikan, tapi URL dan QR harus selalu di-encode.
- **Drift Prisma pada FK komposit** belum terbukti di repo Anda. Langkah verifikasi 3.3 yang memastikannya.
- **Hak Petugas sementara lebih sempit dari SCOPE akhir** (hanya detail lewat kode). Setelah modul WO ada, ganti dengan "aset di WO miliknya".
- **QR di label fisik bergantung pada `APP_URL`.** Mengganti domain nanti membuat label lama mengarah ke alamat lama. Tetapkan domain tetap sebelum mencetak label massal.
- **Excel dengan pengaturan regional Indonesia** biasanya membaca CSV berpemisah koma dalam satu kolom. Jika itu terjadi, tambahkan opsi pemisah `;` pada export. Tidak dibuat sekarang karena belum terbukti dibutuhkan.
- **Edit bersamaan** kini menghasilkan 409. UI harus menampilkan pesan yang jelas, kalau tidak user mengira simpan gagal tanpa sebab.
