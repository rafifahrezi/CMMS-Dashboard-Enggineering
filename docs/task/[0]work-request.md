# Rencana Implementasi: Work Request (`/work-request`) — Engineer.PU

Fitur 3 dari `SCOPE-PER-FITUR.md`. Stack: Next.js 16 (App Router), React 19, Prisma 7, PostgreSQL.
Dibangun di atas `USER-MANAGEMENT-PLAN.md`, `master-data-plan.md`, dan `asset-implementation-plan.md`.

**Tujuan selesai (dari roadmap):** WR dibuat, ditriase, lalu bisa menjadi `CONVERTED`.

**Masalah utama yang harus dipahami dulu:** `CONVERTED` berarti sebuah WO sudah lahir, sedangkan tabel WO belum ada (ERD catatan 6). Rencana ini **tidak** membuat WO. WR menyediakan fungsi `markConverted()` dan kolom `converted_wo_id`. Modul WO nanti memanggilnya di transaksi yang sama dengan pembuatan WO. Route `POST .../convert` mengembalikan 501 sampai modul WO ada. Status `CONVERTED` diuji di level service dengan id WO palsu.

**Prasyarat:**
1. User Management langkah 1–3: `requireUser()`, `can()`, `buildingIds()`, `lib/permissions.ts`, `lib/audit.ts`, `lib/api.ts`.
2. Master Data langkah 1 (`floors.status`) dan endpoint `/api/lookups/:entity`.
3. Asset langkah 1–2: migrasi FK komposit (yang memberi `@@unique` pada `floors` dan `rooms`) dan `lib/assets/service.ts` versi baca. Jangan membuat unique constraint itu dua kali.

Repo belum diperiksa. Cek juga: tempat penyimpanan file yang tersedia di deployment (volume disk atau object storage), batas ukuran body di reverse proxy, dan apakah `zod` dan test runner sudah ada.

---

## 1. Perbedaan terhadap SCOPE-PER-FITUR.md

| Di dokumen | Keputusan | Alasan |
|---|---|---|
| Status `NEW → APPROVED/REJECTED → CONVERTED`, tapi triase juga "gabung duplikat" | Tambah status **`MERGED`** + kolom `merged_into_id` | Gabung adalah hasil triase tersendiri. Memakai `REJECTED` merusak hitungan tolak dan memaksa alasan yang tidak relevan. |
| `CONVERTED` tanpa tabel WO | Kolom `converted_wo_id` (unik, **tanpa FK** dulu) + `markConverted()`. Route convert 501 sampai WO ada | Tidak boleh mengarang tabel WO di sini. FK ditambahkan oleh migrasi modul WO. |
| `prioritas` | Enum `WrPriority`: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. Triase boleh mengubahnya | Master prioritas/SLA belum ada (Master Data "nanti"). Migrasi enum → tabel dilakukan bersama master prioritas. |
| "Lokasi wajib" | **Gedung dan lantai wajib, ruang opsional** + `location_note` (teks, maks. 200) | Aset boleh tanpa ruang (`room_id` nullable), dan keluhan di koridor atau area luar tidak punya ruang. Kalau SCOPE bermaksud ruang wajib, balik satu baris di zod. |
| "Aset opsional" | Aset harus **satu gedung** dengan WR dan berstatus `SELECTABLE_STATUSES`. Lantai/ruang aset boleh berbeda dari lokasi laporan | Kebocoran dari langit-langit ruang Y terlihat di ruang X, dan aset ada di Y. Aset bisa ditautkan belakangan oleh triase (`PATCH /asset`). |
| Petugas membuat WR dengan aset opsional, padahal Petugas tidak punya `asset:list` | Endpoint pencarian khusus `asset-options`, **wajib `floorId`**, hasil maks. 20 dan field minimal. Jalur utama Petugas: scan QR lalu "Laporkan masalah" | Memenuhi fitur tanpa memberi Petugas daftar aset satu gedung penuh. |
| Petugas: "Own" | Petugas hanya `requester_id = dirinya`. BM dan Supervisor: gedungnya **atau** WR milik sendiri | Pindah gedung tidak boleh membuat user kehilangan laporan lamanya. |
| Chief: "Lihat, approve, export" | Chief juga **menolak, menggabung, dan konversi**. Chief tidak bisa membuat WR | "Approve" tanpa hak tolak tidak masuk akal. Konversi: tabel WO memberi Chief hak "Buat". |
| Admin: "Lihat, koreksi data" | `wr:correct`: ubah isi laporan, **alasan wajib**, tidak untuk `CONVERTED`, tidak bisa mengubah status atau pembuat | Koreksi `CONVERTED` lewat modul WO. |
| "Pembuat tidak boleh approve WR miliknya sendiri" | Approve milik sendiri → **403 `SELF_APPROVAL`**. Tolak dan gabung milik sendiri **boleh** | Itu satu-satunya cara menarik laporan yang salah, karena tidak ada status `CANCELLED`. |
| Tidak disebut | Nomor tampil `WR-000123`, diturunkan dari `id` | Tidak perlu kolom atau sequence tambahan. |
| Lampiran foto | Disimpan di storage lokal **di luar `public/`**, diperiksa magic bytes, dilayani lewat route yang cek scope | File di `public/` bisa dibuka siapa saja yang tahu URL-nya. |
| Tidak disebut | Tiga `CHECK` constraint di DB untuk konsistensi status | `MERGED` wajib punya target, `REJECTED` wajib punya alasan, `CONVERTED` wajib punya id WO. |

Dilewati dengan sengaja: notifikasi, status `CANCELLED`, SLA waktu respons (menunggu master SLA).

---

## 2. Status dan transisi

| Dari | Ke | Siapa | Syarat |
|---|---|---|---|
| `NEW` | `APPROVED` | Chief, BM, Supervisor (dalam scope) | **Bukan pembuat WR.** Aset yang ditautkan masih `SELECTABLE`. |
| `NEW` | `REJECTED` | sama | Alasan wajib (min 5 karakter). Pembuat boleh menolak WR sendiri. |
| `NEW` | `MERGED` | sama | Target di gedung sama, status `NEW`/`APPROVED`/`CONVERTED`, bukan dirinya sendiri. |
| `APPROVED` | `REJECTED` | sama | Alasan wajib. |
| `APPROVED` | `CONVERTED` | Supervisor, Chief | Hanya lewat `markConverted()` dari modul WO. |
| `REJECTED`, `MERGED`, `CONVERTED` | — | — | Final. 409 `LOCKED`. |

- Hanya WR berstatus `NEW` yang bisa digabung ke WR lain. Target berstatus `MERGED` ditolak, jadi rantai dan siklus tidak mungkin terjadi.
- Gabung hanya **menautkan**. Lampiran WR duplikat tidak dipindahkan. Detail WR utama menampilkan daftar WR yang digabungkan ke dalamnya.
- `CONVERTED` terkunci total: tidak ada edit, koreksi Admin, lampiran baru, atau perubahan prioritas.

---

## 3. Matriks izin

| Aksi (`lib/permissions.ts`) | Admin | Chief | BM | Supervisor | Petugas |
|---|---|---|---|---|---|
| `wr:read` (list, detail) | ✅ semua | ✅ semua | ✅ gedung + milik sendiri | ✅ gedung + milik sendiri | ✅ milik sendiri |
| `wr:create` | ❌ | ❌ | ✅ | ✅ | ✅ |
| `wr:update-own` (status `NEW`) | — | — | ✅ | ✅ | ✅ |
| `wr:correct` | ✅ | ❌ | ❌ | ❌ | ❌ |
| `wr:triage` (approve, tolak, gabung, ubah prioritas, tautkan aset) | ❌ | ✅ | ✅ | ✅ | ❌ |
| `wr:convert` | ❌ | ✅ | ❌ | ✅ | ❌ |
| `wr:export` | ❌ | ✅ | ❌ | ❌ | ❌ |
| `wr:history` | ✅ | ✅ | ✅ | ✅ | ❌ |

Aturan lampiran: pembuat boleh menambah dan menghapus lampiran miliknya selama WR `NEW`. Peran triase boleh menambah lampiran saat `NEW` atau `APPROVED`. Selain itu 409.

---

## 4. Skema Prisma

```prisma
enum WrStatus   { NEW APPROVED REJECTED MERGED CONVERTED }
enum WrPriority { LOW MEDIUM HIGH CRITICAL }          // urutan deklarasi = urutan sort

model WorkRequest {
  id            Int        @id @default(autoincrement())
  requesterId   Int        @map("requester_id")
  buildingId    Int        @map("building_id")
  floorId       Int        @map("floor_id")
  roomId        Int?       @map("room_id")
  assetId       Int?       @map("asset_id")
  locationNote  String?    @map("location_note")
  description   String
  priority      WrPriority @default(MEDIUM)
  status        WrStatus   @default(NEW)
  decisionNote  String?    @map("decision_note")      // wajib saat REJECTED
  triagedById   Int?       @map("triaged_by_id")
  triagedAt     DateTime?  @map("triaged_at")
  mergedIntoId  Int?       @map("merged_into_id")
  convertedWoId Int?       @unique @map("converted_wo_id")   // FK ditambah modul WO
  convertedById Int?       @map("converted_by_id")
  convertedAt   DateTime?  @map("converted_at")
  createdAt     DateTime   @default(now()) @map("created_at")
  updatedAt     DateTime   @updatedAt      @map("updated_at")

  requester   User   @relation("WrRequester", fields: [requesterId], references: [id], onDelete: Restrict)
  triagedBy   User?  @relation("WrTriager",   fields: [triagedById], references: [id], onDelete: Restrict)
  convertedBy User?  @relation("WrConverter", fields: [convertedById], references: [id], onDelete: Restrict)
  building    Building @relation(fields: [buildingId], references: [id], onDelete: Restrict)
  floor       Floor    @relation(fields: [floorId],    references: [id], onDelete: Restrict)
  room        Room?    @relation(fields: [roomId],     references: [id], onDelete: Restrict)
  asset       Asset?   @relation(fields: [assetId],    references: [id], onDelete: Restrict)
  mergedInto  WorkRequest?  @relation("WrMerge", fields: [mergedIntoId], references: [id], onDelete: Restrict)
  duplicates  WorkRequest[] @relation("WrMerge")
  attachments WrAttachment[]

  @@index([buildingId, status])
  @@index([status, createdAt])
  @@index([requesterId, createdAt])
  @@index([assetId])
  @@index([mergedIntoId])
  @@map("work_requests")
}

model WrAttachment {
  id           Int      @id @default(autoincrement())
  wrId         Int      @map("wr_id")
  storageKey   String   @unique @map("storage_key")   // UUID acak, bukan nama file pengguna
  originalName String   @map("original_name")         // hanya metadata tampilan
  mimeType     String   @map("mime_type")             // hasil sniffing, bukan kiriman klien
  sizeBytes    Int      @map("size_bytes")
  uploadedById Int      @map("uploaded_by_id")
  createdAt    DateTime @default(now()) @map("created_at")
  wr         WorkRequest @relation(fields: [wrId], references: [id], onDelete: Restrict)
  uploadedBy User        @relation(fields: [uploadedById], references: [id], onDelete: Restrict)
  @@index([wrId])
  @@map("wr_attachments")
}
```

Tambahkan relasi balik yang diwajibkan Prisma pada `User`, `Building`, `Floor`, `Room`, `Asset`. Jangan ubah hal lain pada model itu.

### Migrasi SQL tambahan (`migrate dev --create-only`, lalu isi)

```sql
-- konsistensi lokasi (memakai unique (id, building_id) dan (id, floor_id) dari migrasi Asset)
ALTER TABLE work_requests ADD CONSTRAINT wr_floor_building_fk
  FOREIGN KEY (floor_id, building_id) REFERENCES floors (id, building_id);
ALTER TABLE work_requests ADD CONSTRAINT wr_room_floor_fk
  FOREIGN KEY (room_id, floor_id) REFERENCES rooms (id, floor_id);

-- konsistensi status
ALTER TABLE work_requests ADD CONSTRAINT wr_status_fields_ck CHECK (
      ((status = 'MERGED')    = (merged_into_id IS NOT NULL))
  AND ((status = 'CONVERTED') = (converted_wo_id IS NOT NULL))
  AND ((status = 'NEW')       = (triaged_by_id IS NULL))
  AND (status <> 'REJECTED' OR decision_note IS NOT NULL)
  AND (merged_into_id IS NULL OR merged_into_id <> id)
);
```

- **Verifikasi wajib:** setelah migrasi, jalankan `npx prisma migrate dev` sekali lagi. Jika Prisma ingin membuang FK atau CHECK itu, berhenti dan laporkan, jangan diakali.
- Tidak ada `ON DELETE CASCADE` di mana pun. WR tidak pernah dihapus.

---

## 5. Arsitektur

```
prisma/schema.prisma                 + enum, WorkRequest, WrAttachment
lib/permissions.ts                   + aksi wr:*
lib/csv.ts                           toCsv, escapeCell (pindahan dari lib/assets/csv.ts bila sudah ada)
lib/storage.ts                       put/get/remove ke disk lokal (UPLOAD_DIR)
lib/work-requests/rules.ts           transisi, urutan prioritas, wrNumber(), batas file
lib/work-requests/scope.ts           wrScope(user)
lib/work-requests/schemas.ts         zod
lib/work-requests/service.ts         SEMUA akses tabel work_requests + aturan + audit
lib/work-requests/attachments.ts     validasi file + simpan/baca/hapus
lib/assets/service.ts                + searchSelectableAssets(), getSelectableAsset()  (hanya dua fungsi ini)
app/api/work-requests/**/route.ts    Route Handler tipis
app/work-request/**                  UI
```

### 5.1 Instruksi spesifik per file

**`lib/permissions.ts`**
- Tambahkan aksi dan peta role persis seperti bagian 3. Jangan mengubah aksi yang sudah ada.

**`lib/csv.ts`**
- Jika `lib/assets/csv.ts` sudah ada: pindahkan isinya ke sini dan ubah import di modul aset. Jangan menyalin dua versi. Jika belum, buat langsung di sini.

**`lib/storage.ts`**
- Antarmuka tiga fungsi: `put(key, buffer)`, `get(key)`, `remove(key)`. Implementasi disk lokal di `process.env.UPLOAD_DIR`. Gagal cepat jika env kosong atau jalurnya berada di dalam `public/`.
- `key` selalu UUID acak. Jangan pernah memakai nama dari pengguna sebagai jalur file. Tolak `key` yang mengandung `/`, `\`, atau `..`.
- Antarmuka sengaja dibuat sempit supaya penggantian ke S3 nanti tidak menyentuh service.

**`lib/work-requests/rules.ts`**
- `NEXT_STATUS` sesuai bagian 2. `wrNumber(id)` = `"WR-" + String(id).padStart(6, "0")`.
- Batas lampiran: **5 file per WR, 5 MB per file**, MIME yang diizinkan hanya `image/jpeg`, `image/png`, `image/webp`.
- Panjang: `description` 10–2000, `locationNote` ≤ 200, `decisionNote` ≤ 500.

**`lib/work-requests/scope.ts`**
- `wrScope(user)`:
  - Admin, Chief: `{}`.
  - BM, Supervisor: `{ OR: [{ buildingId: { in: await buildingIds(user) } }, { requesterId: user.id }] }`.
  - Petugas: `{ requesterId: user.id }`.
- Semua query: `where: { AND: [wrScope(user), filter] }`. Jangan menggabung dengan spread. `buildingIds()` async, selalu di-`await`.
- Filter `buildingId` dari klien di luar scope menghasilkan daftar kosong.

**`lib/work-requests/schemas.ts`**
- Semua `.strict()`. `status`, `requesterId`, `convertedWoId`, `triagedById` tidak ada di skema mana pun.
- `createSchema`: `buildingId`, `floorId`, `roomId?`, `assetId?`, `locationNote?`, `description`, `priority` (default `MEDIUM`).
- `updateSchema`: field yang sama (semua opsional) + `updatedAt` wajib. Untuk Admin ditambah `correctionReason` (min 5), wajib bila aktor Admin.
- Skema `approve` `{ note?, priority? }`, `reject` `{ reason }`, `merge` `{ targetId, note? }`, `linkAsset` `{ assetId: number | null }`.
- List: `q` (≤ 100), `status`, `priority`, `buildingId`, `floorId`, `roomId`, `assetId`, `mine`, `from`, `to` (`YYYY-MM-DD`), `sort` ∈ `createdAt | priority | status`, `order`, `page`, `pageSize` (default 20, **maksimum 100**).
- `from`/`to` ditafsirkan sebagai hari di zona **Asia/Jakarta**, lalu dikonversi ke rentang UTC. Database tetap UTC.

**`lib/work-requests/service.ts`**
- **Satu-satunya** file yang boleh menyentuh `prisma.workRequest` dan `tx.workRequest`. Query aset hanya lewat dua fungsi di `lib/assets/service.ts`, jangan `prisma.asset` langsung.
- Setiap fungsi menerima `actor` sebagai argumen pertama dan memanggil `assertCan(actor, aksi)` di baris pertama.
- Setiap fungsi tulis berjalan di `prisma.$transaction` dan menulis audit lewat `lib/audit.ts` di transaksi yang sama. Audit gagal berarti perubahan batal.
- **Semua perpindahan status memakai** `updateMany({ where: { id, status: statusSaatDibaca }, data })`. `count === 0` → 409 `STALE`. Itu mencegah dua triase bersamaan menimpa satu sama lain.
- Respons memakai DTO dengan `select` eksplisit: nomor WR, nama gedung/lantai/ruang, kode dan nama aset, nama pembuat dan pentriase, jumlah lampiran. Satu query dengan relasi, tanpa N+1. Jangan kembalikan objek Prisma mentah, jangan kembalikan `storageKey`.
- Detail di luar scope → `NotFoundError` (404).
- Petugas tidak menerima field audit selain `decisionNote` dan status. Pembuat berhak tahu alasan penolakannya.

**`createWr`**
1. `assertCan(actor, "wr:create")`.
2. `buildingId` harus ada di `buildingIds(actor)`, jika tidak → 422 `INVALID_LOCATION` pada field `buildingId`. (Dropdown hanya menawarkan gedung dalam scope, jadi ini hanya terjadi bila request dipalsukan.)
3. Muat gedung, lantai, ruang dalam satu `Promise.all`. Semuanya harus ada dan **aktif secara efektif** (ruang aktif hanya jika lantai dan gedungnya aktif). Lantai harus milik gedung, ruang harus milik lantai. Balas 422 dengan nama field.
4. Jika `assetId`: `getSelectableAsset(actor, assetId)`. Aset harus ada, dalam scope, berstatus `SELECTABLE_STATUSES`, dan `buildingId` sama dengan WR. Jika tidak → 422 `ASSET_NOT_SELECTABLE` atau `ASSET_BUILDING_MISMATCH`.
5. Simpan `status = NEW`, `requesterId = actor.id`. Audit `WR_CREATE`.

**`updateWr`**
- Pembuat: hanya WR milik sendiri berstatus `NEW`. Admin (`wr:correct`): status `NEW`, `APPROVED`, `REJECTED`, `MERGED`, **bukan `CONVERTED`**, dan `correctionReason` wajib.
- Validasi ulang lokasi dan aset dengan nilai gabungan (lama + baru), seperti `createWr`. Master yang **tidak berubah** dibiarkan walau sudah nonaktif.
- `updateMany({ where: { id, status, updatedAt } })`. `count === 0` → 409 `STALE`.
- Audit `WR_UPDATE` (pembuat) atau `WR_CORRECT` (Admin) dengan `before`/`after` hanya untuk field yang berubah, plus alasan koreksi.

**`approve` / `reject` / `merge` / `linkAsset`**
- `approve`: izin `wr:triage`, `actor.id !== requesterId` (jika tidak → 403 `SELF_APPROVAL`). Jika WR punya aset, cek lagi `getSelectableAsset` karena aset bisa sudah `RETIRED` sejak laporan dibuat (422 sampai ditautkan ulang atau dilepas). Boleh mengubah `priority`. Set `triagedById`, `triagedAt`.
- `reject`: alasan wajib. Dari `NEW` atau `APPROVED`. Boleh untuk WR milik sendiri.
- `merge`: target dimuat dalam scope aktor, gedung sama, status `NEW`/`APPROVED`/`CONVERTED`, bukan dirinya. Sumber harus `NEW`. Set `status = MERGED`, `mergedIntoId`.
- `linkAsset(assetId | null)`: izin `wr:triage`, status `NEW` atau `APPROVED`. Aset harus `SELECTABLE` dan satu gedung. `null` melepas tautan. Audit `WR_ASSET_LINK`. Ini jalur untuk keluhan yang asetnya belum teridentifikasi saat dilaporkan.

**`markConverted(tx, actor, wrId, woId)` (kontrak untuk modul WO)**
- Menerima klien transaksi dari pemanggil. **Tidak** membuka transaksi sendiri. Pemanggil (modul WO) membuat WO dan memanggil fungsi ini di transaksi yang sama, agar tidak ada WR `CONVERTED` tanpa WO atau sebaliknya.
- Periksa `wr:convert`, WR dalam scope, status `APPROVED`. `updateMany` dengan precondition status. Isi `convertedWoId`, `convertedById`, `convertedAt`. Audit `WR_CONVERT`.
- Catatan untuk rencana WO: `work_orders.asset_id` sebaiknya wajib. Jika WR tidak punya aset, form konversi harus memaksa memilih aset (lewat `linkAsset`) sebelum WO dibuat.
- Route `POST /api/work-requests/:id/convert` mengembalikan **501** `WO_MODULE_NOT_READY` dan tidak menyentuh data.

**`list`, `get`, `history`, `exportRows`**
- `list`: `count` dan `findMany` lewat `Promise.all`. Pencarian `q` memakai `contains` tanpa membedakan huruf pada `description` dan `locationNote`. Urutan dari whitelist, dengan `id` sebagai pembeda. Antrean triase = `status=NEW`, `sort=priority`, `order=desc`.
- `get`: sertakan lampiran (metadata saja), `mergedInto` (nomor + status), dan daftar WR yang digabung ke dalamnya.
- `history`: dari `audit_logs` (`entityType = "work_requests"`, `entityId = id`) setelah WR lolos cek scope. Jangan kembalikan `ip` dan `userAgent`. Maksimum 50 per halaman.
- `exportRows` (`wr:export`): filter dan scope sama dengan list. Lebih dari **10.000** baris → 422. Audit `WR_EXPORT` ditulis **sebelum** file dikembalikan. Kolom: `wr_number, created_at, requester, building, floor, room, location_note, asset_code, priority, status, decision_note, triaged_by, triaged_at, converted_wo_id, description`. Pakai `lib/csv.ts` (awalan `'` untuk sel berawalan `=`, `+`, `-`, `@`, tab, CR; BOM UTF-8).

**`lib/assets/service.ts` (tambahan, hanya dua fungsi)**
- `getSelectableAsset(actor, assetId)`: aset dalam scope aktor dan berstatus `SELECTABLE_STATUSES`, atau `null`.
- `searchSelectableAssets(actor, { buildingId, floorId, roomId?, q? })`: dalam scope, status selectable, **`floorId` wajib**, maksimum 20 hasil, urut `assetCode`. Mengembalikan `{ id, assetCode, assetName, typeName, roomName }`. Petugas memakai fungsi ini tanpa memiliki `asset:list`.
- Jangan mengubah fungsi lain di modul aset selain memindahkan `csv.ts`.

**`lib/work-requests/attachments.ts`**
- Urutan validasi untuk unggahan: (1) izin dan status WR, (2) jumlah lampiran < 5, (3) `Content-Length` ≤ 6 MB, jika lebih → 413, (4) file ≤ 5 MB, (5) **sniff magic bytes**: JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WEBP `RIFF....WEBP`. Tolak selain itu dengan 415. Abaikan `Content-Type` dan ekstensi dari klien.
- Simpan dengan `storageKey = crypto.randomUUID()`. Catat `mimeType` hasil sniffing. `originalName` dibersihkan (tanpa jalur, maksimum 100 karakter).
- Urutan penulisan: tulis file ke storage, lalu baris DB + audit di transaksi. Jika transaksi gagal, hapus file itu.
- Hapus lampiran: baris DB dan audit dulu di transaksi, lalu `remove(key)` setelah commit. File yatim akibat kegagalan di tengah dibersihkan manual, jangan buat job pembersih sekarang.
- Pembacaan: lewat route yang memuat WR dalam scope (`wrScope`). Header `Content-Type` dari `mimeType` tersimpan, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Disposition: inline` dengan nama file aman.

**`app/api/work-requests/**/route.ts`**
- Di Next 16, `params` adalah `Promise`: `const { id } = await params`. Parse `id` sebagai integer, selain itu 404.
- Pola: `parse zod → requireUser() → service → Response.json()`. Tanpa logika bisnis.
- Route mutasi memeriksa header `Origin` sama dengan host. Unggahan memakai `request.formData()` setelah pemeriksaan `Content-Length`.
- `DELETE /api/work-requests/:id` selalu 405 dengan header `Allow: GET, PATCH`.

**UI (`app/work-request/**`)**
- Server Component membaca lewat service. Mutasi lewat route.
- Tampilan awal berdasarkan role: peran triase melihat antrean `NEW` (prioritas tertinggi dulu), Petugas melihat laporan miliknya. Filter di URL (`searchParams`, `Promise` di Next 16).
- Form laporan dirancang untuk ponsel: tombol besar, `<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple>`. Foto diunggah satu per satu setelah WR tersimpan, supaya laporan tidak hilang bila satu foto gagal.
- Dropdown berantai gedung → lantai → ruang memakai `/api/lookups/:entity?parentId=`. Pemilih aset memakai `asset-options` dan baru aktif setelah lantai dipilih. Dari QR (`/work-request/new?asset=KODE`), lokasi diisi dari aset dan pembuat boleh mengubahnya.
- Dialog gabung mencari WR di gedung yang sama lewat filter list biasa (lantai, ruang, atau aset). Tidak ada endpoint pencarian duplikat khusus, supaya Petugas tidak melihat laporan orang lain.
- Tombol aksi dibuat dari `can()` dan status, hanya untuk kenyamanan. Server tetap menolak. Tombol Konversi dinonaktifkan dengan keterangan "menunggu modul Work Order".
- WR `CONVERTED`, `MERGED`, `REJECTED`: tanpa tombol edit. Alasan penolakan tampil jelas bagi pembuat.
- Waktu ditampilkan dalam WIB. Teks laporan dirender sebagai teks polos.

---

## 6. Daftar route (REST)

Prefix `/api`. Sukses: `{ "data": ... }`. Daftar: `{ "data": [...], "page", "pageSize", "total" }`. Error: `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Izin | Fungsi |
|---|---|---|---|
| GET | `/api/work-requests` | `wr:read` | List. Query: `q`, `status`, `priority`, `buildingId`, `floorId`, `roomId`, `assetId`, `mine`, `from`, `to`, `sort`, `order`, `page`, `pageSize`. |
| POST | `/api/work-requests` | `wr:create` | Buat. Status awal `NEW`. |
| GET | `/api/work-requests/export` | `wr:export` | CSV dengan filter list. |
| GET | `/api/work-requests/asset-options` | `wr:create` | Query: `buildingId`, `floorId` (wajib), `roomId?`, `q?`. Maks. 20 hasil. |
| GET | `/api/work-requests/:id` | `wr:read` | Detail. Di luar scope → 404. |
| PATCH | `/api/work-requests/:id` | `wr:update-own` atau `wr:correct` | Ubah isi. Wajib `updatedAt`. |
| POST | `/api/work-requests/:id/approve` | `wr:triage` | Body `{ note?, priority? }`. |
| POST | `/api/work-requests/:id/reject` | `wr:triage` | Body `{ reason }`. |
| POST | `/api/work-requests/:id/merge` | `wr:triage` | Body `{ targetId, note? }`. |
| PATCH | `/api/work-requests/:id/asset` | `wr:triage` | Body `{ assetId: number \| null }`. |
| POST | `/api/work-requests/:id/convert` | `wr:convert` | **501** sampai modul WO ada. |
| GET | `/api/work-requests/:id/history` | `wr:history` | Riwayat dari audit. |
| POST | `/api/work-requests/:id/attachments` | pembuat atau `wr:triage` | `multipart/form-data`, satu file per request. |
| GET | `/api/work-requests/:id/attachments/:attId` | `wr:read` | Isi file. |
| DELETE | `/api/work-requests/:id/attachments/:attId` | pembuat (saat `NEW`) atau `wr:correct` | Hapus lampiran. |
| DELETE | `/api/work-requests/:id` | — | **Selalu 405.** |

Tidak ada `PUT`. Route statis (`export`, `asset-options`) berada di atas segmen dinamis `[id]`, dan `id` yang bukan integer adalah 404.

### Kode status

| Status | Kapan |
|---|---|
| 200 / 201 | Sukses / dibuat |
| 401 | Tidak login atau sesi habis |
| 403 | Tanpa izin untuk aksi itu, atau `SELF_APPROVAL` |
| 404 | WR tidak ada **atau di luar scope** |
| 405 | `DELETE /api/work-requests/:id` |
| 409 | `INVALID_TRANSITION`, `LOCKED`, `STALE`, batas lampiran tercapai |
| 413 | File melebihi batas |
| 415 | Isi file bukan JPEG/PNG/WEBP |
| 422 | Gagal zod (termasuk field tak dikenal), `INVALID_LOCATION`, `ASSET_NOT_SELECTABLE`, `ASSET_BUILDING_MISMATCH`, export melebihi batas |
| 501 | `WO_MODULE_NOT_READY` pada convert |

---

## 7. Urutan kerja

0. **Prasyarat** (bagian atas). *Selesai kalau:* `requireUser()` bekerja, `/api/lookups` ada, dan dua `@@unique` pada `floors`/`rooms` ada dari migrasi Asset.
1. **Skema + migrasi + CHECK + FK komposit.** *Selesai kalau:* `prisma validate` dan `migrate dev` bersih, `migrate dev` kedua tidak membuang constraint, dan `INSERT` SQL langsung dengan status tidak konsisten ditolak database.
2. **Izin + scope + service baca + route GET + `asset-options`** (termasuk dua fungsi di modul aset). *Selesai kalau:* Petugas hanya melihat WR miliknya, Supervisor gedung A mendapat 404 untuk WR gedung B.
3. **Service tulis + route tulis** (create, update, correct, approve, reject, merge, link asset, `markConverted`, convert 501). *Selesai kalau:* semua tes alur status di bagian 8 lulus.
4. **Lampiran + `lib/storage.ts`.**
5. **Export + `lib/csv.ts`.**
6. **UI.**
7. **Nanti:** route convert aktif bersama modul WO, notifikasi, master prioritas dan SLA (mengganti enum), pembersihan file yatim, penyimpanan object storage, pengurangan metadata EXIF pada foto.

---

## 8. Pengujian

Pakai runner yang sudah ada (jika belum, Vitest) dan **database test terpisah**, dengan folder `UPLOAD_DIR` sementara. Wajib lulus:

**Scope dan izin**
1. Petugas: list hanya WR miliknya. `GET /:id` WR orang lain → 404.
2. Supervisor gedung A: WR gedung B → 404 untuk detail, approve, reject, merge, dan lampiran. WR miliknya sendiri di gedung lama tetap terlihat.
3. Admin dan Chief membuat WR → 403. BM, Supervisor, Petugas → berhasil.
4. `buildingId` di luar gedung pembuat → 422 `INVALID_LOCATION`.
5. Export: Chief 200 dan ada baris `WR_EXPORT`. BM, Supervisor, Admin → 403. Lebih dari 10.000 baris → 422. Sel berawalan `=` diberi `'`.

**Lokasi dan aset**
6. Lantai dari gedung lain atau ruang dari lantai lain → 422 dengan nama field. `INSERT` SQL langsung yang tidak cocok → ditolak database.
7. Gedung, lantai, atau ruang nonaktif (atau ruang aktif di bawah lantai nonaktif) → 422.
8. `roomId` kosong → berhasil. Aset dari gedung lain → 422 `ASSET_BUILDING_MISMATCH`. Aset `RETIRED` → 422 `ASSET_NOT_SELECTABLE`. Aset `OUT_OF_SERVICE` → berhasil.
9. `asset-options` tanpa `floorId` → 422. Petugas mendapat maksimum 20 hasil, tanpa field di luar daftar.

**Alur status**
10. `NEW → APPROVED` oleh Supervisor lain → berhasil. Pembuat meng-approve WR sendiri → 403 `SELF_APPROVAL`. Pembuat menolak WR sendiri → berhasil.
11. `reject` tanpa alasan → 422. Constraint DB: update langsung ke `REJECTED` tanpa `decision_note` → ditolak.
12. `merge`: target `MERGED` → 409. Target diri sendiri → 409. Target gedung lain → 422. Target `CONVERTED` → berhasil. Sumber `APPROVED` → 409.
13. Approve saat aset yang ditautkan sudah `RETIRED` → 422 sampai `linkAsset(null)`.
14. Dua `approve` bersamaan → satu berhasil, satu 409 `STALE`. Approve lalu reject dari `NEW` secara bersamaan → hanya satu yang menang.
15. `markConverted` pada WR `APPROVED` → `CONVERTED` dengan `convertedWoId`. Pada WR `NEW` → 409. Setelah itu PATCH, koreksi Admin, lampiran baru, dan perubahan prioritas → 409 `LOCKED`.
16. `POST /convert` → 501 dan tidak mengubah data.

**Ubah dan koreksi**
17. Pembuat mengubah WR sendiri saat `NEW` → berhasil. Setelah `APPROVED` → 409. Mengirim `status` atau `requesterId` → 422.
18. Admin koreksi tanpa `correctionReason` → 422. Dengan alasan pada WR `REJECTED` → berhasil dan tercatat `WR_CORRECT`. `updatedAt` usang → 409.

**Lampiran**
19. File dengan ekstensi `.jpg` tapi isi HTML atau SVG → 415. `Content-Type` palsu tidak berpengaruh.
20. File 5 MB + 1 byte → 413. Lampiran ke-6 → 409.
21. Petugas lain mengambil lampiran WR orang lain → 404. `storageKey` tidak pernah muncul di respons, dan tidak ada file di bawah `public/`.
22. Transaksi gagal setelah file ditulis → file dibersihkan.

**Audit dan konsistensi**
23. Setiap mutasi menghasilkan baris audit. Audit yang gagal membatalkan perubahan.
24. `GET .../history` tidak mengembalikan `ip` dan `userAgent`. Petugas → 403.
25. `DELETE /api/work-requests/:id` → 405.

---

## 9. Definition of Done

- [ ] Semua 25 tes hijau, ditambah `tsc --noEmit`, lint, dan `build`.
- [ ] `grep -rnE "prisma\.workRequest\.|tx\.workRequest\." app lib --include=*.ts --include=*.tsx | grep -v "^lib/work-requests/"` tidak menghasilkan apa pun.
- [ ] `grep -rnE "prisma\.asset\.|tx\.asset\." app lib --include=*.ts --include=*.tsx | grep -v "^lib/assets/"` tetap kosong.
- [ ] Tidak ada file unggahan di bawah `public/`, dan `UPLOAD_DIR` tidak berada di dalam `public/`.
- [ ] Tidak ada jalur hard delete WR.
- [ ] `prisma migrate dev` kedua kali tidak menghasilkan perubahan.
- [ ] `markConverted` terdokumentasi dengan komentar kontrak untuk modul WO, dan route convert mengembalikan 501.

---

## 10. Kontrak Agent

### Target State

Saat agent selesai, hal berikut harus ada dan terverifikasi:

- Tabel `work_requests` dan `wr_attachments`, enum `WrStatus` dan `WrPriority`, dua FK komposit, dan CHECK constraint `wr_status_fields_ck`. Migrasi ter-apply di database lokal tanpa drift.
- Semua route di bagian 6 ada dengan kode status sesuai tabel. `DELETE /api/work-requests/:id` selalu 405 dan `POST .../convert` selalu 501.
- Matriks izin bagian 3 ditegakkan di `lib/work-requests/service.ts` untuk lima role, termasuk `SELF_APPROVAL`.
- Alur status bagian 2 bekerja, termasuk `MERGED`, dan `markConverted()` dapat dipanggil dari modul WO dalam transaksinya sendiri.
- Semua akses `prisma.workRequest` hanya di `lib/work-requests/`. Akses aset hanya lewat `getSelectableAsset` dan `searchSelectableAssets`.
- Lampiran: sniffing magic bytes, batas 5 file dan 5 MB, penyimpanan di luar `public/`, pembacaan lewat route dengan cek scope.
- Export CSV aman dari formula injection, dibatasi 10.000 baris, dan tercatat di audit.
- Halaman `/work-request`, `/work-request/new`, `/work-request/[id]` ada, ramah ponsel untuk form laporan.
- 25 tes bagian 8 lulus. `tsc --noEmit`, lint, dan `build` lulus (sesuaikan dengan `scripts` di `package.json`).

### Allowed Actions

- Membuat dan mengubah hanya file di daftar bagian 5, ditambah file test-nya.
- Mengubah `prisma/schema.prisma` hanya untuk: enum, model `WorkRequest` dan `WrAttachment`, dan relasi balik pada `User`, `Building`, `Floor`, `Room`, `Asset`.
- Menjalankan `npx prisma migrate dev --create-only`, mengisi SQL bagian 4, lalu `npx prisma migrate dev` dan `npx prisma generate` pada **database lokal**.
- Menjalankan `prisma validate`, `tsc --noEmit`, lint, test, dan `build`.
- Menjalankan `npm install` / `npm ci` untuk paket yang **sudah tercantum di `package.json`**.
- Tidak ada paket baru yang diizinkan. Tambahkan `zod` dan test runner **hanya jika belum ada**.
- Menambah aksi `wr:*` di `lib/permissions.ts`.
- Menambahkan **dua fungsi** (`getSelectableAsset`, `searchSelectableAssets`) di `lib/assets/service.ts`, dan memindahkan `lib/assets/csv.ts` ke `lib/csv.ts` dengan memperbarui import.
- Menambah variabel `UPLOAD_DIR` ke `.env.example` (tanpa nilai rahasia).
- Membuat folder unggahan sementara untuk test dan menulis data uji ke database test terpisah.
- Membaca seluruh isi repo.

### Forbidden Actions

- Menginstal paket apa pun di luar yang diizinkan, termasuk `multer`, `formidable`, `sharp`, `file-type`, library CSV, library antrean, dan SDK object storage.
- Membuat tabel atau route Work Order, PM, atau Inventory. Menambah FK dari `work_requests.converted_wo_id` ke tabel yang belum ada. Mengisi `converted_wo_id` dari route mana pun.
- Mengaktifkan `POST /api/work-requests/:id/convert` untuk benar-benar mengubah data.
- Mengubah model Prisma di luar daftar yang diizinkan. Mengedit migrasi lama atau folder `generated/` secara manual.
- Menjalankan `prisma migrate reset`, `prisma db push`, `prisma migrate deploy`, atau perintah apa pun terhadap database selain lokal/test.
- Menghapus atau melonggarkan CHECK constraint atau FK komposit agar migrasi atau test lolos. Jika `migrate dev` ingin membuangnya, berhenti dan laporkan.
- Menyimpan file di `public/`, di dalam `.next/`, atau di jalur yang bisa dilayani langsung oleh server web. Memakai nama file dari pengguna sebagai jalur penyimpanan.
- Mempercayai `Content-Type` atau ekstensi dari klien. Mengizinkan SVG, HTML, GIF, PDF, atau tipe lain di luar JPEG, PNG, WEBP.
- Mengembalikan `storageKey`, jalur disk, `ip`, `userAgent`, atau objek Prisma mentah ke klien.
- Memindahkan status tanpa precondition `status` pada `updateMany`, atau di luar transaksi yang menulis audit.
- Mengizinkan pembuat meng-approve WR sendiri, atau memberi Admin hak triase atau hak membuat WR.
- Menambahkan parameter "bypass", "skipScope", atau "force" pada service.
- Mengambil `requesterId`, `buildingIds`, `status`, atau `triagedById` dari body, query, header, atau cookie yang bisa diubah klien.
- Membuat hard delete WR, atau melonggarkan `DELETE /api/work-requests/:id` dari 405.
- Menulis `prisma.workRequest.*` di luar `lib/work-requests/`, atau `prisma.asset.*` di luar `lib/assets/`.
- Mengubah fungsi lain di `lib/assets/service.ts`, atau mengubah modul User Management dan Master Data.
- Mengirim email, WhatsApp, atau notifikasi apa pun. Membuat tabel notifikasi.
- Memakai `any`, `@ts-ignore`, `@ts-expect-error`, atau mematikan aturan lint untuk meloloskan build atau test.
- Melonggarkan, menghapus, atau melewati test agar lulus.
- Membaca, mencetak, atau menyalin isi `.env` ke output, log, atau commit.
- Melakukan `git push`, commit langsung ke `main`, atau `--no-verify`.
- Mengakses jaringan di luar yang dibutuhkan `npm install`.
- Mengerjakan modul lain (WO, PM, Inventory, Report) di PR ini.

---

## 11. Yang sengaja dilewati

- Notifikasi (email, WhatsApp, push). Pembuat memeriksa status lewat daftar. Ini keterbatasan yang paling terasa di lapangan.
- Status `CANCELLED`. Pembuat menarik laporan dengan menolak WR sendiri (hanya Supervisor/BM, karena Petugas tidak punya `wr:triage`). Petugas yang salah lapor meminta Supervisor menolaknya.
- SLA dan jam respons. `created_at` dan `triaged_at` sudah cukup untuk laporan nanti.
- Deteksi duplikat otomatis dan pemindahan lampiran saat gabung.
- Re-encode foto dan penghapusan metadata EXIF, object storage, dan job pembersih file yatim.
- Pembatasan laju (rate limit) pembuatan WR.

## 12. Risiko

- **Tempat penyimpanan file belum diketahui.** Jika deployment tidak punya disk persisten (mis. serverless, atau container tanpa volume), foto hilang saat restart. Putuskan lokasi `UPLOAD_DIR` atau pindah ke object storage sebelum produksi. Karena itu `lib/storage.ts` dibuat sempit.
- **Batas ukuran body di reverse proxy.** Nginx menolak body di atas 1 MB secara default (`client_max_body_size`). Foto ponsel 3–5 MB akan gagal dengan 413 sebelum sampai ke aplikasi. Naikkan ke 6 MB.
- **EXIF tidak dibersihkan.** Foto dari ponsel membawa metadata (perangkat, bisa juga koordinat). Dampaknya kecil untuk sistem internal, tetapi catat sebelum WR dibuka untuk pihak luar.
- **Petugas bisa menelusuri aset per lantai** lewat `asset-options`. Dibatasi lantai wajib, 20 hasil, dan field minimal. Ini kompromi yang disengaja agar WR dengan aset tetap bisa dibuat tanpa QR.
- **WR menunggu terlalu lama tanpa notifikasi.** Tanpa notifikasi, antrean `NEW` bergantung pada Supervisor membuka halaman. Pertimbangkan notifikasi di fase berikutnya.
- **Supervisor di gedung tanpa BM** tidak bisa meng-approve WR buatannya sendiri. Chief (semua gedung) atau Supervisor lain di gedung itu yang meng-approve.
- **Pencocokan enum di CHECK constraint** memakai nama enum Prisma (`WrStatus`). Verifikasi dengan `migrate dev` kedua kali, seperti pada FK komposit.
- **Rencana WO harus mematuhi kontrak `markConverted()`** (transaksi bersama, aset wajib saat konversi). Kalau tidak, WR dan WO bisa tidak sinkron.
