# Rencana Implementasi: Work Order (`/work-order`) — Engineer.PU

Fitur 4 dari `SCOPE-PER-FITUR.md`. Stack: Next.js 16 (App Router), React 19, Prisma 7, PostgreSQL.
Dibangun di atas `USER-MANAGEMENT-PLAN.md`, `master-data-plan.md`, `asset-implementation-plan.md`, dan `work-request.md`.

**Tujuan selesai (dari roadmap):** WO berjalan dari `OPEN` sampai `CLOSED` dengan riwayat status lengkap.

---

## 0. Masalah izin yang harus beres lebih dulu

Berdasarkan keterangan Anda (belum saya verifikasi di repo):

- Tabel izin role di DB hanya punya kode lama `work_order.*`. Kode `wo:*` belum ada.
- Sesi membaca izin dari DB (`ctx.permissions`), dan `hasPermission(auth, "wo:read")` memeriksa kode itu.
- Fallback lama hanya ada untuk kode `asset.*`.
- Akibatnya `hasPermission(auth, "wo:read")` bernilai **false untuk semua role**, termasuk Admin.

**Perbaikan yang direncanakan:** menambahkan kode `wo:*` ke DB lewat **migrasi data** untuk setiap role sesuai tabel scope. Tidak memperluas fallback, tidak memberi wildcard, tidak menghapus baris lama. Alasan memilih migrasi, bukan fallback:

| Pilihan | Keputusan | Alasan |
|---|---|---|
| Migrasi data (`INSERT ... ON CONFLICT DO NOTHING`) | **Dipilih** | Data referensi harus ada di semua lingkungan, termasuk production. `seed.ts` tidak dijalankan di production. |
| Memperluas fallback ke `wo:*` | **Tidak** | Dua sumber kebenaran. Jika fallback memberi izin saat DB menolak, pencabutan izin lewat DB menjadi sia-sia. Fallback juga menyembunyikan seed yang gagal. |
| Wildcard `wo:*` atau bypass ADMIN | **Tidak** | Grant eksplisit `wo:*` per kode untuk ADMIN (full override), bukan wildcard dan bukan bypass role. |

Catatan tentang rencana sebelumnya: rencana Asset, WR, Master Data, dan User Management mengasumsikan peta izin di kode (`lib/permissions.ts`). Repo Anda ternyata memakai izin dari DB. Bagian izin di keempat rencana itu perlu diterjemahkan dengan cara yang sama (kode di DB, migrasi data, uji matriks). Saya tidak mengubah file-file itu di sini. Pakai `hasPermission(auth, kode)` yang sudah ada di repo. Di dokumen ini `auth` setara dengan `actor` di rencana lain.

---

## 1. Hasil yang diharapkan: izin per role

Ini adalah **acceptance criteria** untuk bagian izin. Setelah migrasi dan login ulang, `hasPermission(auth, kode)` harus persis seperti tabel ini.

| Kode | Admin | Chief | BM | Supervisor | Petugas | Arti |
|---|---|---|---|---|---|---|
| `wo:read` | ✅ | ✅ | ✅ | ✅ | ✅ | Lihat WO (isi data dibatasi scope) |
| `wo:cost-read` | ✅ | ✅ | ✅ | ✅ | ❌ | Lihat kolom biaya dan persetujuan |
| `wo:create` | ✅ | ✅ | ❌ | ✅ | ❌ | Buat manual atau dari WR |
| `wo:update` | ✅ | ✅ | ❌ | ✅ | ❌ | Ubah rencana dan checklist (WO belum `DONE`) |
| `wo:assign` | ✅ | ✅ | ❌ | ✅ | ❌ | Assign dan ganti petugas |
| `wo:execute` | ✅ | ❌ | ❌ | ❌ | ✅ | Mulai, checklist, foto, submit selesai (ADMIN bypass assignee) |
| `wo:verify` | ✅ | ✅ | ❌ | ✅ | ❌ | Verifikasi atau kembalikan ke pengerjaan |
| `wo:close` | ✅ | ✅ | ❌ | ✅ | ❌ | Tutup WO normal |
| `wo:close-any` | ✅ | ✅ | ❌ | ❌ | ❌ | Tutup WO yang butuh persetujuan |
| `wo:cancel` | ✅ | ✅ | ❌ | ✅ | ❌ | Batalkan WO `OPEN`/`ASSIGNED` |
| `wo:cancel-any` | ✅ | ✅ | ❌ | ❌ | ❌ | Batalkan WO yang sudah berjalan |
| `wo:approve` | ✅ | ✅ | ✅ | ❌ | ❌ | Memutuskan persetujuan biaya/shutdown |
| `wo:correct` | ✅ | ✅ | ❌ | ❌ | ❌ | Koreksi data dengan alasan, termasuk WO `CLOSED` |

Kesesuaian dengan tabel scope Anda:
- Admin: Full override operasional → semua 13 kode `wo:*` (eksplisit, tanpa wildcard).
- Chief: Buat, ubah, approve, koreksi closed → `create`, `update`, `approve`, `correct`. **Saya tambahkan** `assign`, `verify`, `close`, `close-any`, `cancel`, `cancel-any`, supaya WO yang butuh persetujuan punya penutup dan tidak macet bila Supervisor tidak ada. Hapus baris yang tidak Anda inginkan.
- BM: Lihat, approve biaya besar atau shutdown → `read`, `cost-read`, `approve`.
- Supervisor: Buat, assign, verifikasi, close WO normal → `create`, `update`, `assign`, `verify`, `close`. **Saya tambahkan** `cancel` untuk WO yang belum berjalan.
- Petugas: Update status, checklist, foto, part, submit selesai → `read`, `execute`. Tanpa `cost-read`.

Izin hanya menjawab "boleh melakukan aksi ini". Data mana yang boleh disentuh ditentukan terpisah oleh `woScope` (bagian 5).

### Langkah penegakan

1. **Temukan dulu (hanya baca, laporkan):** definisi `hasPermission`, tempat `ctx.permissions` dibuat dan kapan (saat login atau tiap request), skema tabel izin role dan isinya, kode fallback `asset.*` dan semantiknya, serta semua pemakaian kode `work_order.` di kode (menu sidebar, halaman, API).
2. **Migrasi data idempotent** (`prisma migrate dev --create-only`, isi SQL):

   ```sql
   -- SESUAIKAN nama tabel/kolom dengan schema.prisma dan hasil langkah 1.
   -- Bentuknya bisa tabel `permissions` + relasi, atau kolom kode langsung. Laporkan yang mana.
   INSERT INTO <role_permissions> (<role>, <permission_code>)
   VALUES ('CHIEF', 'wo:read'), ('CHIEF', 'wo:create'), ...   -- persis tabel di atas
   ON CONFLICT DO NOTHING;
   ```
3. **Konstanta bertipe** `WO_PERMISSIONS` dan `WO_PERMISSION_MATRIX` di kode (daftar kode dan matriks tabel di atas). Dipakai oleh uji, bukan oleh `hasPermission`. Fungsinya mendeteksi selisih antara kode dan DB.
4. **Ganti pemakaian `work_order.*`** di kode (menu, halaman, API) dengan `wo:read`. Baris lama di DB **dibiarkan**.
5. **Segarkan izin sesi.** Jika `ctx.permissions` dibangun saat sesi dibuat, sesi yang sudah login tetap memakai izin lama. Jangan hapus sesi otomatis. Tulis langkah deploy: "setelah migrasi, minta semua user login ulang, atau jalankan pembatalan sesi terkontrol oleh Admin".
6. **Fail closed:** kode yang tidak ada di DB bernilai `false`. Tidak ada fallback untuk `wo:*`.

---

## 2. Prasyarat

1. User Management langkah 1–3 (sesi, `auth`, `audit`, `lib/api.ts`), atau padanannya di repo.
2. Master Data langkah 1 dan `/api/lookups`.
3. Asset langkah 1–3: migrasi FK komposit, `lib/assets/service.ts` dengan `getSelectableAsset`, dan `SELECTABLE_STATUSES`.
4. Work Request langkah 1–3: tabel `work_requests`, `markConverted()`, dan `lib/storage.ts`.
5. **Pekerjaan izin di bagian 1** (langkah 1–4) selesai.

Repo belum diperiksa. Cek juga: helper scope yang sudah ada (ikuti pola `assetScope`), dan apakah `zod` dan test runner sudah terpasang.

---

## 3. Perbedaan terhadap SCOPE-PER-FITUR.md

| Di dokumen | Keputusan | Alasan |
|---|---|---|
| `wo_parts_used` dan "part mengurangi stok otomatis" | **Ditunda ke Inventory.** Tidak ada tabel atau endpoint part di sini | `spare_parts` dan `stock_balances` belum ada. Tabel tanpa FK ke part adalah data yang tidak bisa dipercaya. Kontrak `consumeParts()` ada di bagian 6. Status `WAITING_PART` tetap berfungsi. |
| "Approval bertingkat dengan batas dari Master Data" | Tabel **`wo_approvals`**. Batas sementara dari env | Batas approval belum ada di Master Data. Angkanya **tidak saya karang**, Anda yang menentukan (bagian 7). |
| Alur status tidak punya jalan keluar | Tambah **`CANCELLED`** dan jalur **`DONE → IN_PROGRESS`** (kembali ke pengerjaan) | Tanpa `CANCELLED`, WO salah buat menumpuk di backlog. Tanpa jalur kembali, hasil kerja yang gagal verifikasi tidak bisa diulang. |
| `biaya` | `estimated_cost` dan `actual_cost`, `Decimal(14,2)` | Float tidak boleh dipakai untuk uang. Persetujuan memakai yang terbesar dari keduanya. |
| `prioritas` | Enum `WoPriority` (sama dengan WR) | Master prioritas belum ada. |
| Tidak disebut | `title`, `due_at`, `is_emergency`, `requires_shutdown`, `rework_count` | Judul untuk daftar. `due_at` untuk backlog dan keterlambatan. Darurat tidak boleh menunggu approval. Shutdown memicu persetujuan BM (SCOPE bagian PM). |
| "Close WO normal" oleh Supervisor | **Normal = tidak butuh persetujuan apa pun**. Selain itu hanya Chief yang menutup | SCOPE tidak mendefinisikan "normal". Ini tafsiran saya, konfirmasi dulu. |
| Petugas "Own (assigned)" | Hanya WO yang `assignee_id`-nya dirinya. Tanpa kolom biaya dan persetujuan | Biaya tidak relevan bagi Petugas. Dan sebagian bisa sensitif. |
| WR "konversi ke WO" (route 501 di rencana WR) | **Diaktifkan di sini**, satu transaksi dengan pembuatan WO | Kontrak `markConverted()`. |
| Tidak disebut | Aset dengan WO terbuka **tidak bisa dipensiunkan atau dipindah gedung** | `building_id` WO adalah snapshot. Memindah aset membuat WO hilang dari scope Supervisor lama. Titik kait `TODO(WO/PM)` di rencana Asset diaktifkan. |
| `pm_schedule_id` | Kolom biasa **tanpa FK** | Tabel PM belum ada. FK ditambah modul PM. |
| "Riwayat status lengkap" | `wo_status_logs` untuk transisi. `audit_logs` untuk perubahan lain | Satu sumber per jenis peristiwa, tanpa penulisan ganda. |
| Lampiran foto sebelum dan sesudah | `wo_attachments.kind`: `BEFORE`, `AFTER`, `OTHER` | Dibutuhkan untuk syarat submit. Memakai ulang storage dan validasi gambar dari WR. |

---

## 4. Alur status

```
OPEN → ASSIGNED → IN_PROGRESS ⇄ WAITING_PART → DONE → VERIFIED → CLOSED
                       ↑___________________________|   (DONE → IN_PROGRESS: pengerjaan ulang)
Batal: OPEN/ASSIGNED → CANCELLED ;  IN_PROGRESS/WAITING_PART → CANCELLED (Chief)
Final: CLOSED, CANCELLED
```

| Dari → Ke | Izin | Aktor | Syarat |
|---|---|---|---|
| (buat) → `OPEN` | `wo:create` | — | Aset `SELECTABLE`. Tipe `PM` hanya untuk aset `ACTIVE`. |
| `OPEN` → `ASSIGNED` | `wo:assign` | — | Lewat endpoint `assign`. Petugas aktif dan punya akses ke gedung WO. |
| `ASSIGNED` → `IN_PROGRESS` | `wo:execute` | assignee | Persetujuan wajib terpenuhi, **kecuali `is_emergency`**. |
| `IN_PROGRESS` → `WAITING_PART` | `wo:execute` atau `wo:update` | assignee atau perencana | Alasan wajib. |
| `WAITING_PART` → `IN_PROGRESS` | `wo:execute` atau `wo:update` | assignee atau perencana | — |
| `IN_PROGRESS` → `DONE` | `wo:execute` | assignee | Semua task wajib selesai. Foto sesuai tipe. Catatan penyelesaian untuk CM. |
| `DONE` → `VERIFIED` | `wo:verify` | bukan assignee | Mengisi `verified_by_id`, `verified_at`. |
| `DONE` → `IN_PROGRESS` | `wo:verify` | — | Alasan wajib. `rework_count + 1`. |
| `VERIFIED` → `CLOSED` | `wo:close` (normal) atau `wo:close-any` | — | Persetujuan terpenuhi **termasuk untuk WO darurat**. |
| `OPEN`/`ASSIGNED` → `CANCELLED` | `wo:cancel` | — | Alasan wajib. |
| `IN_PROGRESS`/`WAITING_PART` → `CANCELLED` | `wo:cancel-any` | — | Alasan wajib. |

Aturan tambahan:
- `CLOSED` dan `CANCELLED` terkunci. Perubahan hanya lewat `wo:correct` dengan alasan (bagian 6, `correctWo`).
- Aturan foto (`PHOTO_RULES`, mudah diubah): tipe `CM` dan `PM` butuh minimal 1 foto `BEFORE` dan 1 `AFTER`. Tipe `INSPECTION` tanpa syarat foto.
- Catatan penyelesaian (`completion_note`, min 10 karakter) wajib untuk tipe `CM`.
- `started_at` hanya terisi saat mulai **pertama kali**. `done_at` diperbarui tiap kali kembali ke `DONE`.
- Tidak ada perpindahan status yang boleh lewat `PATCH`. Semua lewat endpoint `transition`.

---

## 5. Skema Prisma

```prisma
enum WoType        { PM CM INSPECTION }
enum WoPriority    { LOW MEDIUM HIGH CRITICAL }
enum WoStatus      { OPEN ASSIGNED IN_PROGRESS WAITING_PART DONE VERIFIED CLOSED CANCELLED }
enum ApprovalStatus{ PENDING APPROVED REJECTED }
enum WoPhotoKind   { BEFORE AFTER OTHER }

model WorkOrder {
  id               Int         @id @default(autoincrement())
  type             WoType
  title            String
  description      String?
  assetId          Int         @map("asset_id")
  buildingId       Int         @map("building_id")          // snapshot dari aset saat dibuat; tidak bisa diubah klien
  wrId             Int?        @unique @map("wr_id")
  pmScheduleId     Int?        @map("pm_schedule_id")       // tanpa FK; FK ditambah modul PM
  assigneeId       Int?        @map("assignee_id")
  createdById      Int         @map("created_by_id")
  priority         WoPriority  @default(MEDIUM)
  status           WoStatus    @default(OPEN)
  isEmergency      Boolean     @default(false) @map("is_emergency")
  requiresShutdown Boolean     @default(false) @map("requires_shutdown")
  estimatedCost    Decimal?    @db.Decimal(14, 2) @map("estimated_cost")
  actualCost       Decimal?    @db.Decimal(14, 2) @map("actual_cost")
  dueAt            DateTime?   @map("due_at")
  startedAt        DateTime?   @map("started_at")
  doneAt           DateTime?   @map("done_at")
  verifiedAt       DateTime?   @map("verified_at")
  verifiedById     Int?        @map("verified_by_id")
  closedAt         DateTime?   @map("closed_at")
  closedById       Int?        @map("closed_by_id")
  cancelledAt      DateTime?   @map("cancelled_at")
  cancelReason     String?     @map("cancel_reason")
  waitingReason    String?     @map("waiting_reason")
  completionNote   String?     @map("completion_note")
  reworkCount      Int         @default(0) @map("rework_count")
  createdAt        DateTime    @default(now()) @map("created_at")
  updatedAt        DateTime    @updatedAt @map("updated_at")

  asset      Asset        @relation(fields: [assetId],    references: [id], onDelete: Restrict)
  building   Building     @relation(fields: [buildingId], references: [id], onDelete: Restrict)
  wr         WorkRequest? @relation("WoFromWr", fields: [wrId], references: [id], onDelete: Restrict)
  assignee   User?        @relation("WoAssignee",  fields: [assigneeId],   references: [id], onDelete: Restrict)
  createdBy  User         @relation("WoCreator",   fields: [createdById],  references: [id], onDelete: Restrict)
  verifiedBy User?        @relation("WoVerifier",  fields: [verifiedById], references: [id], onDelete: Restrict)
  closedBy   User?        @relation("WoCloser",    fields: [closedById],   references: [id], onDelete: Restrict)
  tasks       WoTask[]
  attachments WoAttachment[]
  statusLogs  WoStatusLog[]
  approvals   WoApproval[]

  @@index([buildingId, status])
  @@index([assigneeId, status])
  @@index([assetId, createdAt])
  @@index([status, dueAt])
  @@index([type, status])
  @@map("work_orders")
}

model WoTask {
  id          Int       @id @default(autoincrement())
  woId        Int       @map("wo_id")
  seq         Int
  description String
  isRequired  Boolean   @default(true) @map("is_required")
  isDone      Boolean   @default(false) @map("is_done")
  doneAt      DateTime? @map("done_at")
  doneById    Int?      @map("done_by_id")
  note        String?
  wo     WorkOrder @relation(fields: [woId], references: [id], onDelete: Restrict)
  doneBy User?     @relation(fields: [doneById], references: [id], onDelete: Restrict)
  @@unique([woId, seq])
  @@map("wo_tasks")
}

model WoAttachment {
  id           Int          @id @default(autoincrement())
  woId         Int          @map("wo_id")
  kind         WoPhotoKind
  storageKey   String       @unique @map("storage_key")
  originalName String       @map("original_name")
  mimeType     String       @map("mime_type")
  sizeBytes    Int          @map("size_bytes")
  uploadedById Int          @map("uploaded_by_id")
  createdAt    DateTime     @default(now()) @map("created_at")
  wo         WorkOrder @relation(fields: [woId], references: [id], onDelete: Restrict)
  uploadedBy User      @relation(fields: [uploadedById], references: [id], onDelete: Restrict)
  @@index([woId, kind])
  @@map("wo_attachments")
}

model WoStatusLog {
  id         Int        @id @default(autoincrement())
  woId       Int        @map("wo_id")
  fromStatus WoStatus?  @map("from_status")    // null pada catatan pertama
  toStatus   WoStatus   @map("to_status")
  actorId    Int        @map("actor_id")
  reason     String?
  createdAt  DateTime   @default(now()) @map("created_at")
  wo    WorkOrder @relation(fields: [woId], references: [id], onDelete: Restrict)
  actor User      @relation(fields: [actorId], references: [id], onDelete: Restrict)
  @@index([woId, createdAt])
  @@map("wo_status_logs")
}

model WoApproval {
  id           Int            @id @default(autoincrement())
  woId         Int            @map("wo_id")
  requiredRole Role           @map("required_role")   // BUILDING_MANAGER atau CHIEF
  status       ApprovalStatus @default(PENDING)
  decidedById  Int?           @map("decided_by_id")
  decidedAt    DateTime?      @map("decided_at")
  note         String?
  createdAt    DateTime       @default(now()) @map("created_at")
  wo        WorkOrder @relation(fields: [woId], references: [id], onDelete: Restrict)
  decidedBy User?     @relation(fields: [decidedById], references: [id], onDelete: Restrict)
  @@unique([woId, requiredRole])
  @@map("wo_approvals")
}
```

Tambahkan relasi balik yang diwajibkan Prisma pada `User`, `Building`, `Asset`, dan `WorkRequest`. Jangan ubah hal lain pada model itu. Pada `WorkRequest`, tambahkan relasi `convertedWo` untuk kolom `converted_wo_id` yang sudah ada.

### Migrasi SQL tambahan (`migrate dev --create-only`, lalu isi)

```sql
-- WR.converted_wo_id sekarang punya tujuan nyata
ALTER TABLE work_requests ADD CONSTRAINT wr_converted_wo_fk
  FOREIGN KEY (converted_wo_id) REFERENCES work_orders (id);

-- konsistensi status dan biaya
ALTER TABLE work_orders ADD CONSTRAINT wo_state_ck CHECK (
      (status IN ('OPEN','CANCELLED') OR assignee_id IS NOT NULL)
  AND ((status = 'CLOSED')    = (closed_at IS NOT NULL))
  AND ((status = 'CANCELLED') = (cancel_reason IS NOT NULL))
  AND (status NOT IN ('VERIFIED','CLOSED') OR verified_by_id IS NOT NULL)
  AND (estimated_cost IS NULL OR estimated_cost >= 0)
  AND (actual_cost    IS NULL OR actual_cost    >= 0)
);
```

- **Verifikasi wajib:** setelah migrasi jalankan `npx prisma migrate dev` sekali lagi. Jika Prisma ingin membuang FK atau CHECK itu, berhenti dan laporkan.
- Tidak ada `ON DELETE CASCADE`. WO tidak pernah dihapus.
- Hubungan dua arah `work_orders.wr_id` dan `work_requests.converted_wo_id` dijaga oleh service dalam satu transaksi. Ada tesnya.

---

## 6. Arsitektur

```
prisma/migrations/<ts>_wo_permissions/      migrasi data izin wo:* (bagian 1)
prisma/schema.prisma                        + enum, 5 model, relasi balik
lib/work-orders/rules.ts                    TRANSITIONS, OPEN_STATUSES, PHOTO_RULES, woNumber(), batas
lib/work-orders/approval.ts                 requiredRoles(), syncApprovals(), approvalPolicy()
lib/work-orders/scope.ts                    woScope(auth)
lib/work-orders/schemas.ts                  zod
lib/work-orders/queries.ts                  countOpenWorkOrders(tx, assetId) — tanpa import modul aset
lib/work-orders/service.ts                  SEMUA akses tabel work_orders + aturan + log
lib/work-orders/attachments.ts              validasi + simpan, memakai lib/uploads.ts dan lib/storage.ts
lib/uploads.ts                              sniffImage(), batas ukuran (diekstrak dari WR)
app/api/work-orders/**/route.ts             Route Handler tipis
app/api/work-requests/[id]/convert/route.ts 501 → delegasi ke createFromWr()
app/work-order/**                           UI
.env.example                                + WO_APPROVAL_CHIEF_ABOVE, WO_APPROVAL_BM_ABOVE
```

### 6.1 Instruksi spesifik per file

**Migrasi izin dan kode izin** — lihat bagian 1. Semua pengecekan di service memakai `hasPermission(auth, "wo:...")` yang sudah ada. **Dilarang** memeriksa `auth.role === "ADMIN"` sebagai pengganti izin. Pengecualian tertulis yang memang berbasis role: kecocokan `required_role` pada persetujuan, pengecekan penugasan (`assignee_id`), dan bypass eksplisit ADMIN untuk separation-of-duties (self-approval, assignee, verifier, uploader).

**`lib/work-orders/rules.ts`**
- `TRANSITIONS`: array `{ from, to, perm, actor, guards }` persis tabel bagian 4. Semua perpindahan status membaca tabel ini, tidak ada `if` per status tersebar.
- `OPEN_STATUSES = [OPEN, ASSIGNED, IN_PROGRESS, WAITING_PART, DONE, VERIFIED]` (semua kecuali `CLOSED` dan `CANCELLED`). Diekspor untuk modul Asset dan PM.
- `woNumber(id)` = `"WO-" + String(id).padStart(6, "0")`.
- Batas lampiran: 20 file per WO (maks. 5 `BEFORE`, 5 `AFTER`, 10 `OTHER`), 5 MB per file, JPEG/PNG/WEBP.
- Panjang: `title` 3–120, `description` ≤ 2000, `reason` 5–500, `completionNote` ≤ 2000.

**`lib/work-orders/scope.ts`**
- `woScope(auth)`: Admin dan Chief `{}`. BM dan Supervisor `{ buildingId: { in: await buildingIds(auth) } }`. Petugas `{ assigneeId: auth.userId }`.
- Gunakan helper scope yang sudah ada di repo. `buildingIds()` async, selalu di-`await`. Daftar kosong berarti tidak ada hasil.
- Semua query memakai `where: { AND: [woScope(auth), filter] }`. Jangan gabung dengan spread.

**`lib/work-orders/approval.ts`**
- `approvalPolicy()` membaca `WO_APPROVAL_CHIEF_ABOVE` dan `WO_APPROVAL_BM_ABOVE` (integer rupiah). Jika kosong atau bukan angka → lempar error konfigurasi yang jelas saat dipakai, jangan memakai angka bawaan yang dikarang. Pastikan `BM_ABOVE > CHIEF_ABOVE`.
- `requiredRoles(wo)` dengan `cost = max(estimatedCost ?? 0, actualCost ?? 0)` (aritmetika `Prisma.Decimal`, jangan `Number`):
  - `requiresShutdown` → `BUILDING_MANAGER`.
  - `cost > BM_ABOVE` → `BUILDING_MANAGER` dan `CHIEF`.
  - `cost > CHIEF_ABOVE` → `CHIEF`.
  - Jika tidak ada → himpunan kosong (**WO normal**).
- `syncApprovals(tx, wo)`: buat baris `PENDING` untuk role yang diperlukan tapi belum ada. Hapus baris `PENDING` yang tidak diperlukan lagi. Biarkan baris `APPROVED` dan `REJECTED`.
- Saat `estimatedCost`, `actualCost`, atau `requiresShutdown` berubah, baris `REJECTED` direset ke `PENDING` (perencana merevisi), lalu panggil `syncApprovals`. Baris `APPROVED` tetap berlaku selama role-nya masih diperlukan.
- `isSatisfied(wo, approvals)`: semua role di `requiredRoles(wo)` punya baris `APPROVED`.
- Titik pemeriksaan: `ASSIGNED → IN_PROGRESS` (kecuali `isEmergency`) dan `VERIFIED → CLOSED` (selalu). Gagal → 409 `APPROVAL_REQUIRED` dengan daftar role yang belum menyetujui.

**`lib/work-orders/schemas.ts`**
- Semua `.strict()`. `status`, `buildingId`, `createdById`, `wrId`, `verifiedById`, `closedById`, `reworkCount` tidak ada di skema masukan mana pun.
- `createSchema`: `type`, `assetId`, `title`, `description?`, `priority`, `dueAt?`, `estimatedCost?`, `requiresShutdown?`, `isEmergency?`, `assigneeId?`, `tasks?: [{ description, isRequired }]` (maks. 50).
- `updateSchema`: field perencanaan di atas kecuali `type` dan `assetId`, plus `updatedAt` wajib. Untuk `wo:correct` ditambah `correctionReason` (min 5) dan boleh memuat `completionNote`, `actualCost`.
- `transitionSchema`: `{ to, reason?, completionNote? }`. `assignSchema`: `{ assigneeId }`. `approvalDecisionSchema`: `{ decision: "APPROVED" | "REJECTED", note? }`.
- Biaya diterima sebagai string desimal (`"1250000.00"`), maksimum 12 digit di depan koma. Jangan menerima float.
- List query: `q` (≤ 100, mencari `title`, kode aset, nomor WO), `status` (boleh banyak), `type`, `priority`, `buildingId`, `assetId`, `assigneeId`, `mine`, `overdue`, `awaitingMyApproval`, `from`, `to` (`YYYY-MM-DD`, ditafsirkan di Asia/Jakarta), `sort` ∈ `dueAt | createdAt | priority | status`, `order`, `page`, `pageSize` (default 20, **maksimum 100**).

**`lib/work-orders/service.ts`**
- **Satu-satunya** file di `app/` dan `lib/` (selain `queries.ts`) yang boleh menyentuh `prisma.workOrder` dan `tx.workOrder`. Aset hanya lewat `getSelectableAsset` dari modul Asset, WR hanya lewat service WR.
- Setiap fungsi menerima `auth` sebagai argumen pertama dan memeriksa `hasPermission` di baris pertama.
- Fungsi tulis berjalan di `prisma.$transaction`. Perubahan status menulis `wo_status_logs` di transaksi yang sama. Perubahan lain menulis `audit_logs`. Log gagal berarti perubahan batal.
- **Semua perpindahan status** memakai `updateMany({ where: { id, status: statusSaatDibaca }, data })`. `count === 0` → 409 `STALE`.
- Detail di luar scope → `NotFoundError` (404).
- Respons memakai DTO dengan `select` eksplisit (nama aset dan lokasi, nama petugas dan pembuat, tugas, metadata lampiran, log status). Tanpa N+1. Kolom biaya dan `approvals` **dibuang untuk auth tanpa `wo:cost-read`**. Jangan kembalikan `storageKey`.

**`createWo` (manual)**
1. `hasPermission(auth, "wo:create")`.
2. `getSelectableAsset(auth, assetId)`. Null → 422 `ASSET_NOT_SELECTABLE`. Tipe `PM` mensyaratkan aset `ACTIVE`.
3. `buildingId = asset.buildingId` (snapshot). Status `OPEN`, `createdById = auth.userId`.
4. Jika `assigneeId` diberikan: validasi dan langsung `ASSIGNED` (dua baris log: `null→OPEN`, `OPEN→ASSIGNED`).
5. Simpan `tasks` (nomor urut dari 1). Panggil `syncApprovals`. Tulis log status awal dan audit `WO_CREATE`.

**`createFromWr(auth, wrId, input)`**
- Satu transaksi: muat WR dalam scope WR (404), status harus `APPROVED` (409). Aset: `input.assetId` atau `wr.assetId`, salah satunya wajib (422 `ASSET_REQUIRED`). Aset harus `SELECTABLE` dan satu gedung dengan WR.
- Buat WO seperti `createWo` (`wrId` diisi, `priority` default dari WR, `description` dari WR bila kosong, `title` default dari 80 karakter pertama deskripsi WR), lalu panggil `markConverted(tx, auth, wrId, woId, { assetId })` dari modul WR. Gagal di mana pun → keduanya batal.
- `wr_id` bersifat unik, jadi konversi ganda ditolak database (map ke 409).
- Ubah `markConverted` di modul WR hanya untuk menerima `assetId` opsional (mengisi `work_requests.asset_id` bila masih kosong). Jangan ubah hal lain.
- Route `POST /api/work-requests/:id/convert` kini memanggil fungsi ini (menggantikan 501), izin `wr:convert` di WR dan `wo:create` di sini. Uji 501 di rencana WR diganti uji konversi.

**`transition(auth, id, body)`**
1. Muat WO dalam scope. Cari aturan di `TRANSITIONS` untuk `(status, to)`. Tidak ada → 409 `INVALID_TRANSITION`.
2. `hasPermission(auth, rule.perm)`.
3. Aktor: `assignee` → `wo.assigneeId === auth.userId`. `assignee_or_planner` → assignee atau punya `wo:update`. Verifikasi → `auth.userId !== wo.assigneeId`.
4. Guard sesuai tabel bagian 4 (alasan, persetujuan, task wajib, foto, catatan). Kegagalan mengembalikan 422 dengan **daftar kekurangan** (mis. `{ missing: ["task:3", "photo:AFTER"] }`).
5. Aturan tutup: jika `requiredRoles(wo)` tidak kosong, butuh `wo:close-any`, jika kosong cukup `wo:close`.
6. `updateMany` dengan precondition status, isi kolom waktu dan pelaku yang relevan, `INSERT` ke `wo_status_logs`.

**`assignWo`**
- Izin `wo:assign`. Status `OPEN`, `ASSIGNED`, `IN_PROGRESS`, atau `WAITING_PART`. Petugas harus berrole `PETUGAS`, status `ACTIVE`, dan punya `buildingId` WO di `user_buildings`. Selain itu 422 `INVALID_ASSIGNEE`.
- `OPEN` menjadi `ASSIGNED` (dengan log). Status lain tidak berubah. Audit `WO_ASSIGN` (mencatat petugas lama dan baru).
- Endpoint opsi: `GET /api/work-orders/:id/assignee-options` mengembalikan Petugas aktif yang eligible (`id`, `name`) untuk pemegang `wo:assign`.

**`updateWo` dan `correctWo`**
- `updateWo` (`wo:update`): status `OPEN`..`WAITING_PART`, wajib `updatedAt`, `updateMany` dengan precondition `updatedAt` dan status. `count === 0` → 409. Jika biaya atau shutdown berubah → reset dan sinkron persetujuan.
- `correctWo` (`wo:correct`): status mana pun **kecuali `CANCELLED`**, `correctionReason` wajib, hanya field yang diizinkan skema. Audit `WO_CORRECT` dengan `before`/`after`. Perubahan `actualCost` memanggil `syncApprovals`. Status tidak pernah berubah lewat koreksi.
- Selain itu WO `DONE` ke atas: `updateWo` → 409 `LOCKED`.

**`decideApproval`**
- Izin `wo:approve`. Baris dicari berdasarkan `(woId, requiredRole)`. `auth.role` harus sama dengan `requiredRole` (403 `WRONG_APPROVER_ROLE`). BM hanya untuk WO di gedungnya (scope, 404 selain itu).
- Pembuat WO tidak boleh memutuskan persetujuan atas WO buatannya sendiri (403 `SELF_APPROVAL`).
- Keputusan hanya dari `PENDING`, selain itu 409. Audit `WO_APPROVAL`. `REJECTED` tidak mengubah status WO. Perencana merevisi biaya atau shutdown (yang mereset ke `PENDING`) atau membatalkan WO.

**`tasks`**
- Tambah, ubah deskripsi atau `isRequired`, hapus: `wo:update`, status ≤ `WAITING_PART`. `seq` dirapikan setelah hapus.
- Centang (`isDone`, `note`): assignee, status `IN_PROGRESS` atau `WAITING_PART`. Mengisi `doneAt` dan `doneById`.

**`lib/work-orders/attachments.ts` dan `lib/uploads.ts`**
- Ekstrak `sniffImage()` dan batas ukuran dari `lib/work-requests/attachments.ts` ke `lib/uploads.ts`, lalu pakai di kedua modul. Perilaku WR tidak boleh berubah (tes WR harus tetap hijau).
- Unggahan: assignee saat `IN_PROGRESS` atau `WAITING_PART` (`BEFORE` juga boleh saat `ASSIGNED`). Pemegang `wo:update` boleh menambah `OTHER` sampai sebelum `CLOSED`. Hapus: pengunggah, dengan jendela status yang sama. Status lain → 409.
- Urutan: tulis file ke storage, lalu baris DB dan audit di transaksi. Gagal → hapus file. Hapus: baris DB dan audit dulu, `remove(key)` setelah commit.
- Pembacaan lewat route dengan cek `woScope`. Header `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.

**Kontrak untuk modul lain**
- `lib/work-orders/queries.ts` mengekspor `countOpenWorkOrders(tx, assetId)`. **Aktifkan titik kait di modul Asset:** `changeStatus` ke `RETIRED` dan perubahan `buildingId` ditolak 409 `HAS_OPEN_WORK` bila hasilnya > 0. File ini tidak boleh mengimpor modul aset, supaya tidak ada impor melingkar.
- `createFromPm(auth, scheduleId, ...)` dan `consumeParts(tx, auth, woId, items)` **tidak diimplementasikan di sini**. Dokumentasikan sebagai komentar kontrak. PM akan membuat WO dengan `pm_schedule_id` lewat service ini. Inventory akan membuat `wo_parts_used` dan mengurangi stok di transaksi yang sama dengan pencatatan pemakaian.

**`app/api/work-orders/**/route.ts`**
- Di Next 16, `params` adalah `Promise`: `const { id } = await params`. `id` yang bukan integer → 404.
- Pola: `parse zod → auth → service → Response.json()`. Tanpa logika bisnis. Route mutasi memeriksa header `Origin`.
- `DELETE /api/work-orders/:id` selalu 405 dengan `Allow: GET, PATCH`.
- Uang dikirim sebagai string desimal, bukan angka.

**UI (`app/work-order/**`)**
- Server Component membaca lewat service. Mutasi lewat route. Waktu ditampilkan dalam WIB.
- Tampilan awal: Petugas melihat tugas miliknya (urut `dueAt`). Supervisor melihat "Perlu di-assign", "Menunggu verifikasi". BM dan Chief melihat "Menunggu persetujuan saya". Filter di URL.
- Halaman detail: info, checklist, foto (dikelompokkan `BEFORE`/`AFTER`), persetujuan (hanya `wo:cost-read`), dan lini masa dari `wo_status_logs`. Panel eksekusi untuk assignee dirancang untuk ponsel: tombol besar, `capture="environment"`.
- Tombol aksi dibuat dari `hasPermission` dan status, hanya untuk kenyamanan. Server tetap menolak. Aksi yang gagal syarat menampilkan daftar kekurangan dari respons 422.
- WO `CLOSED` dan `CANCELLED`: tanpa tombol edit, hanya "Koreksi" untuk pemegang `wo:correct`.

---

## 7. Daftar route (REST)

Prefix `/api`. Sukses: `{ "data": ... }`. Daftar: `{ "data": [...], "page", "pageSize", "total" }`. Error: `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Izin | Fungsi |
|---|---|---|---|
| GET | `/api/work-orders` | `wo:read` | List dalam scope. |
| POST | `/api/work-orders` | `wo:create` | Buat manual. |
| GET | `/api/work-orders/:id` | `wo:read` | Detail + tugas, lampiran, log status. |
| PATCH | `/api/work-orders/:id` | `wo:update` atau `wo:correct` | Ubah rencana, atau koreksi dengan `correctionReason`. |
| POST | `/api/work-orders/:id/assign` | `wo:assign` | Body `{ assigneeId }`. |
| GET | `/api/work-orders/:id/assignee-options` | `wo:assign` | Petugas yang eligible. |
| POST | `/api/work-orders/:id/transition` | sesuai tabel bagian 4 | Body `{ to, reason?, completionNote? }`. |
| PATCH | `/api/work-orders/:id/approvals/:role` | `wo:approve` | `:role` = `BUILDING_MANAGER` atau `CHIEF`. Body `{ decision, note? }`. |
| POST | `/api/work-orders/:id/tasks` | `wo:update` | Tambah tugas. |
| PATCH | `/api/work-orders/:id/tasks/:taskId` | `wo:execute` (centang) atau `wo:update` (ubah) | `{ isDone?, note? }` atau `{ description?, isRequired? }`. |
| DELETE | `/api/work-orders/:id/tasks/:taskId` | `wo:update` | Hapus tugas (status ≤ `WAITING_PART`). |
| POST | `/api/work-orders/:id/attachments` | `wo:execute` atau `wo:update` | `multipart/form-data`, field `kind`, satu file per request. |
| GET | `/api/work-orders/:id/attachments/:attId` | `wo:read` | Isi file. |
| DELETE | `/api/work-orders/:id/attachments/:attId` | pengunggah | Hapus lampiran. |
| POST | `/api/work-requests/:id/convert` | `wr:convert` + `wo:create` | Konversi WR menjadi WO. |
| DELETE | `/api/work-orders/:id` | — | **Selalu 405.** |

Tidak ada `PUT`. Tidak ada endpoint part (menunggu Inventory). Tidak ada endpoint export (laporan di modul Report).

### Kode status

| Status | Kapan |
|---|---|
| 200 / 201 | Sukses / dibuat |
| 401 | Tidak login atau sesi habis |
| 403 | Tanpa izin, `SELF_APPROVAL`, `WRONG_APPROVER_ROLE`, bukan assignee |
| 404 | WO tidak ada **atau di luar scope**, `id` bukan integer |
| 405 | `DELETE /api/work-orders/:id` |
| 409 | `INVALID_TRANSITION`, `LOCKED`, `STALE`, `APPROVAL_REQUIRED`, `HAS_OPEN_WORK`, batas lampiran |
| 413 / 415 | Ukuran berlebih / isi file bukan JPEG/PNG/WEBP |
| 422 | Gagal zod, `ASSET_NOT_SELECTABLE`, `ASSET_REQUIRED`, `INVALID_ASSIGNEE`, syarat submit belum lengkap (dengan daftar kekurangan) |
| 500 | Konfigurasi batas persetujuan kosong atau tidak valid (pesan generik ke klien, detail di log server) |

---

## 8. Urutan kerja

0. **Temukan (hanya baca).** Jawab semua butir langkah 1 di bagian 1. Laporkan hasilnya ke user sebelum mengubah apa pun.
1. **Izin `wo:*`:** migrasi data, konstanta matriks, ganti pemakaian `work_order.*`, uji matriks. *Selesai kalau:* tabel bagian 1 cocok persis lewat jalur nyata (login → `ctx.permissions` → `hasPermission`).
2. **Skema + migrasi + CHECK + FK ke `work_requests`.** *Selesai kalau:* `prisma validate` dan `migrate dev` bersih, `migrate dev` kedua tidak membuang constraint, dan `UPDATE` langsung ke `CLOSED` tanpa `closed_at` ditolak database.
3. **Rules + scope + approval + service baca + route GET.** *Selesai kalau:* Supervisor gedung A mendapat 404 untuk WO gedung B, dan Petugas hanya melihat yang di-assign kepadanya.
4. **Service tulis + route tulis** (create, update, correct, assign, transition, approval, tugas, konversi WR, titik kait Asset). *Selesai kalau:* semua uji alur, approval, dan kontrak lulus.
5. **Lampiran + `lib/uploads.ts`** (tes WR tetap hijau).
6. **UI.**
7. **Nanti:** `createFromPm` (modul PM), part dan stok (modul Inventory), batas persetujuan dari Master Data, notifikasi, laporan (MTTR, backlog) di modul Report.

---

## 9. Pengujian

Pakai runner yang sudah ada (jika belum, Vitest) dan **database test terpisah** dengan `UPLOAD_DIR` sementara. Uji izin harus melewati jalur nyata yang sama dengan produksi, bukan memalsukan `ctx.permissions`. Wajib lulus:

**Izin (inti masalah di bagian 0)**
1. Pada DB tanpa migrasi izin, `hasPermission(auth, "wo:read")` false untuk semua role (bukti penyebab, bukan syarat lulus produksi).
2. Setelah migrasi: matriks 5 role × 13 kode di bagian 1 **sama persis**. Tidak ada ✅ ekstra atau ❌ yang hilang.
3. Kode di `WO_PERMISSION_MATRIX` selalu ada di DB (mendeteksi selisih kode vs DB). Kode yang tidak dikenal → false.
4. Tidak ada pemakaian string `work_order.` di `app/` dan `lib/`. Baris lama di DB tetap ada.
5. Admin tidak bisa transisi apa pun (403). Fallback `asset.*` tetap berfungsi seperti sebelumnya, dan tidak ada fallback untuk `wo:*`.

**Scope**
6. Supervisor gedung A: WO gedung B → 404 untuk detail, transition, assign, tugas, persetujuan, lampiran.
7. Petugas: list hanya WO yang di-assign kepadanya. Setelah di-reassign, WO itu 404. Tidak menerima kolom biaya dan persetujuan.
8. BM: melihat WO gedungnya. Transisi, assign, dan ubah → 403.
9. Chief dan Admin melihat semua gedung.
10. `buildingId` di body ditolak (422). `building_id` WO sama dengan aset saat dibuat.

**Pembuatan**
11. Aset `RETIRED` → 422. Aset `OUT_OF_SERVICE` + `CM` → berhasil. `OUT_OF_SERVICE` + `PM` → 422. Aset di luar scope → 422.
12. `createFromWr`: WR `APPROVED` menjadi WO `OPEN` dan WR `CONVERTED`, kedua kolom tautan konsisten. WR `NEW` → 409. WR tanpa aset dan tanpa `assetId` → 422. Dengan `assetId` → aset WR terisi. Dua konversi bersamaan → satu berhasil. Kegagalan membuat WO → WR tetap `APPROVED`.
13. Biaya negatif → 422 (dan constraint DB menolak SQL langsung). Biaya float di body → 422.

**Penugasan dan alur**
14. Assignee bukan Petugas, nonaktif, atau tanpa akses gedung → 422 `INVALID_ASSIGNEE`. Reassign saat `IN_PROGRESS` tidak mengubah status.
15. Jalur penuh `OPEN → … → CLOSED` menulis `wo_status_logs` berurutan (dari, ke, pelaku, waktu).
16. Transisi tak sah → 409. Dari `CLOSED` atau `CANCELLED` → 409. Dua transisi bersamaan → satu 409 `STALE`.
17. Submit tanpa task wajib, tanpa foto `AFTER` (CM), atau tanpa catatan → 422 dengan daftar kekurangan. `INSPECTION` tanpa foto → boleh.
18. Verifikasi oleh assignee → 403. Kembali ke pengerjaan: alasan wajib, `rework_count + 1`. `started_at` tidak berubah.
19. Tutup WO normal oleh Supervisor → berhasil. WO yang butuh persetujuan oleh Supervisor → 403, oleh Chief → berhasil.
20. WO `CLOSED`: `PATCH` oleh Supervisor → 409 `LOCKED`. `correct` oleh Chief atau Admin dengan alasan → berhasil dan tercatat. Tanpa alasan → 422. Oleh Supervisor → 403. Status tidak berubah lewat koreksi.
21. Batalkan `OPEN` oleh Supervisor → berhasil. Batalkan `IN_PROGRESS` oleh Supervisor → 403, oleh Chief → berhasil. Alasan wajib.

**Persetujuan**
22. Batas: biaya sama dengan `CHIEF_ABOVE` → tanpa persetujuan. Satu rupiah di atasnya → `CHIEF`. Di atas `BM_ABOVE` → `BM` dan `CHIEF`. `requires_shutdown` → `BM`.
23. Mulai tanpa persetujuan → 409 `APPROVAL_REQUIRED` dengan daftar role. `is_emergency` boleh mulai, tapi tutup tetap diblokir sampai disetujui.
24. Pembuat menyetujui WO sendiri → 403 `SELF_APPROVAL`. BM menyetujui baris `CHIEF` → 403. BM gedung lain → 404.
25. Menaikkan biaya ke tingkat lebih tinggi setelah disetujui → baris baru `PENDING`. Setelah `REJECTED`, mengubah biaya mereset ke `PENDING`.
26. Konfigurasi batas kosong → error konfigurasi yang jelas, bukan angka bawaan.

**Tugas, lampiran, kontrak**
27. Petugas mencentang tugas saat `IN_PROGRESS` → berhasil. Saat `DONE` → 409. Bukan assignee → 404.
28. Lampiran: sniffing magic bytes (HTML berekstensi `.jpg` → 415), batas per `kind`, jendela status, akses lewat scope, `storageKey` tidak bocor. Tes lampiran WR tetap hijau setelah ekstraksi.
29. Pensiun aset atau pindah gedung dengan WO terbuka → 409 `HAS_OPEN_WORK`. Setelah WO `CLOSED` atau `CANCELLED` → berhasil.
30. Perubahan non-status menulis audit. Audit atau log status yang gagal membatalkan perubahan. `DELETE /api/work-orders/:id` → 405.

---

## 10. Definition of Done

- [ ] Semua 30 tes hijau, ditambah `tsc --noEmit`, lint, dan `build`.
- [ ] Tabel izin bagian 1 terbukti lewat login nyata ke aplikasi lokal untuk kelima role (menu dan aksi sesuai).
- [ ] `grep -rnE "prisma\.workOrder\.|tx\.workOrder\." app lib --include=*.ts --include=*.tsx | grep -vE "^lib/work-orders/"` kosong.
- [ ] `grep -rnE "prisma\.asset\.|tx\.asset\." app lib --include=*.ts --include=*.tsx | grep -v "^lib/assets/"` tetap kosong.
- [ ] `grep -rn "work_order\." app lib` kosong. Baris lama di DB tidak dihapus.
- [ ] Tidak ada jalur hard delete WO, dan tidak ada file unggahan di bawah `public/`.
- [ ] `prisma migrate dev` kedua kali tidak menghasilkan perubahan.
- [ ] Kontrak `createFromPm` dan `consumeParts` terdokumentasi sebagai komentar, tanpa implementasi.

---

## 11. Kontrak Agent

### Target State

Saat agent selesai, hal berikut harus ada dan terverifikasi:

- Kode izin `wo:*` (13 kode) ada di DB untuk setiap role lewat migrasi data idempotent. `hasPermission(auth, kode)` menghasilkan matriks bagian 1 persis, lewat sesi dan `ctx.permissions` yang nyata. Tidak ada fallback, wildcard, atau bypass untuk `wo:*`.
- Semua pemakaian kode `work_order.*` di aplikasi sudah diganti. Baris lama di DB tidak disentuh.
- Tabel `work_orders`, `wo_tasks`, `wo_attachments`, `wo_status_logs`, `wo_approvals`, lima enum baru, FK `work_requests.converted_wo_id`, dan CHECK `wo_state_ck` ter-apply di database lokal tanpa drift.
- Semua route di bagian 7 ada dengan kode status sesuai tabel. `DELETE /api/work-orders/:id` selalu 405.
- Alur status bagian 4 berjalan lewat satu tabel `TRANSITIONS`, dengan precondition status di setiap perpindahan dan log di transaksi yang sama.
- Persetujuan bertingkat bekerja berdasarkan `max(estimated, actual)` dan `requires_shutdown`, dengan batas dari env tanpa nilai karangan.
- Konversi WR menjadi WO atomik dan konsisten dua arah. Titik kait Asset (`HAS_OPEN_WORK`) aktif.
- Semua akses `prisma.workOrder` hanya di `lib/work-orders/`. Petugas tidak pernah menerima kolom biaya dan persetujuan.
- Halaman `/work-order`, `/work-order/new`, `/work-order/[id]`, dengan panel eksekusi ramah ponsel.
- 30 tes bagian 9 lulus. `tsc --noEmit`, lint, dan `build` lulus (sesuaikan dengan `scripts` di `package.json`).

### Allowed Actions

- Langkah 0: membaca seluruh repo, dan menjalankan query `SELECT` read-only ke database lokal untuk melihat tabel izin dan isinya.
- Membuat dan mengubah hanya file di daftar bagian 6, ditambah file test-nya.
- Mengubah `prisma/schema.prisma` hanya untuk: enum baru, lima model baru, relasi balik pada `User`, `Building`, `Asset`, `WorkRequest`.
- Membuat migrasi data izin `wo:*` (isi SQL disesuaikan dengan hasil langkah 0).
- Menjalankan `npx prisma migrate dev --create-only`, mengisi SQL, lalu `npx prisma migrate dev` dan `npx prisma generate` pada **database lokal**.
- Menjalankan `prisma validate`, `tsc --noEmit`, lint, test, dan `build`.
- Menjalankan `npm install` / `npm ci` untuk paket yang **sudah tercantum di `package.json`**. Tidak ada paket baru yang diizinkan. Tambahkan `zod` dan test runner **hanya jika belum ada**.
- Mengganti string kode `work_order.*` dengan `wo:read` pada kode aplikasi (menu, halaman, API).
- Mengubah modul lain **hanya** pada titik berikut: (a) `markConverted()` dan route `convert` di modul WR (bagian 6); (b) titik kait `HAS_OPEN_WORK` di `changeStatus` dan perubahan `buildingId` di modul Asset; (c) ekstraksi `sniffImage()` ke `lib/uploads.ts` dengan perilaku WR tidak berubah.
- Menambah `WO_APPROVAL_CHIEF_ABOVE` dan `WO_APPROVAL_BM_ABOVE` ke `.env.example` (tanpa nilai rahasia).
- Menulis data uji ke database test terpisah dan folder unggahan sementara.

### Forbidden Actions

- Menginstal paket apa pun di luar yang diizinkan, termasuk library state machine, library uang, library antrean, dan SDK object storage.
- Menghapus, mengubah, atau me-rename baris `work_order.*` di tabel izin. Menjalankan `DELETE` atau `UPDATE` pada tabel izin di luar `INSERT ... ON CONFLICT DO NOTHING` untuk kode `wo:*`.
- Memperluas fallback `asset.*` ke `wo:*`, menambah wildcard (`wo:*`, `*`), atau membuat bypass berbasis role tanpa grant eksplisit. Kebijakan saat ini: ADMIN memang mendapat semua `wo:*` lewat grant eksplisit + bypass SoD yang didokumentasikan.
- Mengganti `hasPermission` dengan pengecekan `auth.role === ...` di service, kecuali dua pengecualian tertulis di bagian 6.1.
- Memalsukan `ctx.permissions` atau `hasPermission` di tes izin matriks.
- Menghapus sesi aktif atau mengubah cara `ctx.permissions` dibangun tanpa persetujuan user. Cukup dokumentasikan langkah deploy.
- Mengubah model Prisma di luar daftar yang diizinkan. Mengedit migrasi lama, atau folder `generated/` secara manual.
- Menjalankan `prisma migrate reset`, `prisma db push`, `prisma migrate deploy`, atau perintah apa pun terhadap database selain lokal/test.
- Menghapus atau melonggarkan FK atau CHECK constraint agar migrasi atau test lolos. Jika `migrate dev` ingin membuangnya, berhenti dan laporkan.
- Mengarang angka batas persetujuan atau memberi nilai bawaan di kode. Hanya dari env.
- Memakai `Float` atau `Number` untuk uang. Mengembalikan biaya sebagai angka JSON.
- Mengubah status lewat `PATCH`, atau perpindahan status tanpa precondition status pada `updateMany`, tanpa `wo_status_logs`, atau di luar transaksi.
- Mengambil `buildingId`, `status`, `assigneeId` milik orang lain, `createdById`, atau `reworkCount` dari body, query, header, atau cookie yang bisa diubah klien.
- Menambahkan parameter "bypass", "skipScope", "force", atau "skipApproval" pada service. Melewati persetujuan selain lewat `is_emergency` pada titik mulai.
- Membuat tabel, endpoint, atau kolom part dan stok (`wo_parts_used`, `spare_parts`, `consumeParts` nyata), tabel atau FK PM, atau modul Report.
- Membuat hard delete WO, atau melonggarkan `DELETE /api/work-orders/:id` dari 405.
- Menulis `prisma.workOrder.*` di luar `lib/work-orders/`, atau `prisma.asset.*` di luar `lib/assets/`.
- Menyimpan file di `public/` atau memakai nama file pengguna sebagai jalur. Mempercayai `Content-Type` atau ekstensi dari klien.
- Mengembalikan `storageKey`, objek Prisma mentah, atau kolom biaya dan persetujuan kepada auth tanpa `wo:cost-read`.
- Mengirim email, WhatsApp, atau notifikasi apa pun.
- Memakai `any`, `@ts-ignore`, `@ts-expect-error`, atau mematikan aturan lint untuk meloloskan build atau test.
- Melonggarkan, menghapus, atau melewati test agar lulus (termasuk uji matriks izin).
- Membaca, mencetak, atau menyalin isi `.env` ke output, log, atau commit.
- Melakukan `git push`, commit langsung ke `main`, atau `--no-verify`.
- Mengakses jaringan di luar yang dibutuhkan `npm install`.
- Mengerjakan modul lain (PM, Inventory, Report) di PR ini.

---

## 12. Yang sengaja dilewati

- Pemakaian part dan pengurangan stok (menunggu Inventory). `WAITING_PART` hanya menandai status.
- Pembuatan WO otomatis dari PM (menunggu modul PM).
- Notifikasi penugasan, persetujuan, dan verifikasi.
- Pengambilalihan persetujuan BM oleh Chief bila gedung tidak punya BM aktif.
- Biaya tenaga kerja dan vendor terperinci. `actual_cost` diisi manual oleh perencana atau lewat koreksi.
- Export dan laporan WO (MTTR, backlog, kepatuhan). Datanya sudah tersedia lewat `started_at`, `done_at`, `closed_at`, `due_at`, dan `wo_status_logs`.
- Tanda tangan digital pada verifikasi.

## 13. Risiko

- **Keterangan izin belum diverifikasi.** Seluruh bagian 1 bergantung pada deskripsi Anda tentang `ctx.permissions` dan fallback `asset.*`. Langkah 0 memastikan bentuk tabel izin dan waktu pembuatan `ctx.permissions` sebelum apa pun diubah.
- **Sesi yang sudah login tidak otomatis melihat izin baru** bila `ctx.permissions` dibangun saat login. Tanpa login ulang, user akan tetap mendapat 403 walau migrasi sudah jalan.
- **Dua gaya kode izin.** Kode lama memakai titik (`asset.read`, `work_order.*`), kode baru memakai titik dua (`wo:read`). Saya mengikuti `wo:read` dari Anda. Pertimbangkan menyeragamkan semuanya di PR terpisah. Jangan dicampur dengan pekerjaan ini.
- **Rencana Asset, WR, Master Data, dan User Management mengasumsikan izin di kode.** Jika repo memakai izin dari DB, bagian itu perlu disesuaikan sebelum dikerjakan agen. Kalau mau, saya perbarui keempat file itu.
- **Batas persetujuan belum ada angkanya.** Tanpa nilai di env, WO bertarif tidak bisa dihitung persetujuannya. Tentukan angka `CHIEF_ABOVE` dan `BM_ABOVE` bersama pemilik proses.
- **Definisi "WO normal" adalah tafsiran saya** (tanpa persetujuan apa pun). Jika yang dimaksud berbeda, ubah `requiredRoles` dan aturan tutup di satu tempat.
- **Gedung tanpa BM aktif** akan menahan WO yang butuh persetujuan shutdown. Pastikan setiap gedung punya BM, atau putuskan aturan pengambilalihan Chief.
- **Hak tambahan Chief dan Supervisor** (`assign`, `verify`, `close`, `cancel`) melampaui tabel scope Anda. Itu keputusan saya untuk menghindari WO macet. Hapus dari matriks bila tidak diinginkan, lalu ubah migrasi dan uji matriks.
- **Pengerjaan ulang tanpa batas.** `DONE → IN_PROGRESS` bisa berulang. `rework_count` dicatat untuk laporan, tanpa batas keras.
- **Ketergantungan berat ke modul WR dan Asset.** Perubahan kecil di keduanya (bagian 6) harus tidak merusak tesnya. Jalankan seluruh test suite sebelum selesai.
