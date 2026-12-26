# Maintenance (PM) — Implementation Plan

**Stack:** Next.js 16 App Router · React 19 · TypeScript · Tailwind 4 · Prisma 7 · PostgreSQL  
**Prasyarat:** Work Order Management (modul 4) sudah matang dan lulus verifikasi.  
**Dependensi modul:** Asset (2) + Work Order (4).  
**Output agent:** dokumen ini sebagai kontrak implementasi.

---

## Target State

Ketika agent selesai, sistem harus memiliki:

1. **Schema & migrations**
   - Tabel `pm_templates` (per `equipment_type_id`), `pm_template_items` (checklist), `pm_schedules` (per asset), plus tabel pendukung status log / approval bila diperlukan.
   - Permission codes `pm:*` di-seed idempotent (pola sama dengan `wo:*`).
   - Role matrix: ADMIN, CHIEF, BUILDING_MANAGER, SUPERVISOR, TEKNISI sesuai spesifikasi scope.

2. **Domain service layer**
   - `lib/pm/` (atau `lib/maintenance/`) berisi service murni: list, get, create/update template, create/update/reschedule schedule, approve, auto-generate WO, overdue query.
   - Semua mutasi status lewat transaksi + optimistic concurrency (pola `updateMany` + count === 0 → 409 STALE).
   - Auto-generate WO memanggil service WO yang sudah ada (`createFromPm` / setara); **tidak** menduplikasi logic WO.

3. **Authorization & scope (Fase 2)**
   - Permission codes: minimal `pm:read`, `pm:template-manage`, `pm:schedule-create`, `pm:schedule-update`, `pm:schedule-approve`, `pm:reschedule`, `pm:generate` (final set diselaraskan dengan matrix).
   - Scope data:
     | Role              | Scope data                          | Aksi utama                                      |
     |-------------------|-------------------------------------|-------------------------------------------------|
     | Admin             | All                                 | Template + jadwal (setup penuh)                 |
     | Chief             | All                                 | CRUD, approve jadwal                            |
     | Building Manager  | Gedung                              | Lihat, approve jadwal yang mengganggu operasional |
     | Supervisor        | Tim / building scope                | Buat & ubah jadwal (status “diajukan”)          |
     | Petugas (Teknisi) | Own (assignee / assigned schedule)  | Lihat jadwal tugasnya                           |
   - Out-of-scope detail/mutasi → 404 (sama pola WO).
   - Default deny; legacy permission tidak digunakan.

4. **Aturan tulis & validasi (Fase 3)**
   - Satu file Zod schema dipakai API + form. Schema update memakai `.strict()`.
   - Asset `OUT_OF_SERVICE` atau `RETIRED` **tidak boleh** dijadwalkan (409).
   - Perubahan jadwal oleh Supervisor → status `PENDING_APPROVAL` sampai Chief approve.
   - Jadwal yang butuh shutdown / mengganggu operasional → butuh persetujuan Building Manager.
   - Reschedule wajib alasan (`reason` required).

5. **Fitur bisnis**
   - Template PM per **equipment type** (bukan per asset) — hemat (≈54 tipe vs 1.247 aset).
   - Jadwal PM per asset, di-generate / di-instantiate dari template.
   - Kalender PM dengan filter gedung + family.
   - Auto-generate Work Order saat `next_due` jatuh tempo (job/cron atau on-demand trigger yang aman).
   - Daftar PM overdue.
   - Penjadwalan ulang dengan alasan wajib.

6. **API endpoints** (ringkasan; detail di section Endpoint)
   - CRUD template + items.
   - CRUD / list / calendar / overdue schedules.
   - Approve / reject schedule changes.
   - Reschedule.
   - Trigger generate WO (atau job internal).

7. **UI**
   - Route: `/maintenance` (list + calendar + overdue), `/maintenance/templates`, `/maintenance/templates/[id]`, `/maintenance/schedules/[id]`, form new/edit.
   - Role-aware queue-first UI (mirip WO).
   - WIB timestamps; tidak ada metrik buatan; tidak ada restricted DOM tersembunyi.

8. **Tests**
   - Security/authz tests (real login/DB path) untuk semua permission + scope.
   - Integration tests: generate WO, overdue, reschedule + approval, asset status guard, concurrency.
   - Tidak ada fake passes / relaxed security tests.

9. **Verifikasi**
   - `npx tsc --noEmit` pass.
   - `npm run lint` 0 error.
   - Security + integration tests hijau.
   - `npm run build` pass.
   - `npx prisma migrate deploy` di setiap environment sebelum start.
   - Grep bersih dari literal permission legacy yang tidak boleh dipakai aplikasi.

10. **Deploy notes**
    - Setelah migrate permission, user harus re-login / session refresh agar `pm:*` termuat.
    - Tidak menaruh `migrate deploy` di `next start` (hindari race multi-instance).
    - Tree tetap dirty sampai review; tidak auto-commit/push.

---

## Allowed Actions

Agent **boleh** melakukan:

- Membaca dan meniru pola yang sudah ada di:
  - `lib/work-orders/service.ts`
  - `lib/authorization/*`
  - `lib/prisma.ts`
  - Prisma migrations WO (`20261226000000_work_order`, `20261226000100_wo_permissions`)
  - `tests/security/authz.test.ts` + `wo-integration.test.ts`
  - `package.json` scripts (`prisma generate && …`)

- Menambah:
  - Model Prisma + migration SQL baru (idempotent permission seed).
  - `lib/pm/` (atau `lib/maintenance/`) service, types, transitions.
  - Zod schemas di satu file shared (API + form).
  - API route handlers di `app/api/...`.
  - Halaman App Router di `app/maintenance/...`.
  - Permission codes + role matrix di authorization layer.
  - Tests security + integration baru.
  - Hook ke Asset (tolak schedule pada OUT_OF_SERVICE/RETIRED) dan ke WO (create WO dari PM due).

- Menjalankan:
  - `npx prisma migrate dev` / `deploy` di environment yang dikonfigurasi.
  - `npx prisma generate`.
  - `npx tsc --noEmit`, `npm run lint`, `npm run test:security`, `npm run test:integration`, `npm run build`.
  - Restart dev server + hapus `.next` bila cache Prisma lama.

- Memperbarui `package.json` scripts hanya jika diperlukan (mis. menambah test file ke `test:integration`), tanpa menambah dependensi baru.

- Menulis dokumentasi ringkas di file ini atau `docs/task/` jika sudah ada pola sejenis.

---

## Forbidden Actions

Agent **tidak boleh**:

1. **Menambah dependensi baru** (package.json dependencies/devDependencies) tanpa instruksi eksplisit.
2. **Rebuild / refactor modul lain** di luar scope PM (jangan sentuh WR, Asset core, auth core kecuali permission matrix + hook yang diperlukan).
3. **Menggunakan / merujuk permission legacy** `work_order.*` atau string permission lama di app/ dan lib/.
4. **Membuat tabel manual** atau memakai `prisma db push` di environment production-like; wajib migration SQL + `migrate deploy`.
5. **Meletakkan `prisma migrate deploy` di script `next start`** (race condition multi-instance).
6. **Menduplikasi logic create Work Order**; harus memanggil service WO yang sudah ada.
7. **Mengizinkan schedule** pada asset berstatus `OUT_OF_SERVICE` atau `RETIRED`.
8. **Self-approval** atau bypass approval flow (Supervisor change → PENDING sampai Chief; operational impact → BM).
9. **Mengembalikan storageKey** atau data sensitif di DTO (ikuti pola attachment WO jika nanti ada file).
10. **Fake / relaxed security tests**; semua authz test harus lewat real login + DB path.
11. **Commit / push** otomatis; tree tetap dirty untuk review manusia.
12. **Mengubah status WO lewat jalur non-transition** atau mem-bypass aturan STALE/409.
13. **Hard-code threshold / magic number** di luar env atau konstanta yang sudah ada pola di WO.
14. **Menampilkan metrik buatan** atau menyembunyikan UI berdasarkan role dengan DOM tersembunyi (harus server-side scope + 404).
15. **Mengabaikan timezone**; semua tampilan waktu pakai WIB seperti WO.

---

## Data Model (usulan)

```prisma
// pm_templates — satu template per equipment type (bisa lebih dari satu template per type)
model PmTemplate {
  id                String   @id @default(cuid())
  equipmentTypeId   String
  name              String
  description       String?
  estimatedDuration Int?     // menit
  requiresShutdown  Boolean  @default(false)
  isActive          Boolean  @default(true)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt
  // relations: items, createdBy, etc.
  items             PmTemplateItem[]
  schedules         PmSchedule[]
}

model PmTemplateItem {
  id          String @id @default(cuid())
  templateId  String
  sortOrder   Int
  title       String
  description String?
  isRequired  Boolean @default(true)
  // optional: measurement type, pass/fail, etc.
  template    PmTemplate @relation(...)
}

// pm_schedules — instance per asset
model PmSchedule {
  id              String   @id @default(cuid())
  assetId         String
  templateId      String
  frequencyType   FrequencyType  // DAILY | WEEKLY | MONTHLY | QUARTERLY | YEARLY | CUSTOM_DAYS
  frequencyValue  Int            // e.g. 30 untuk CUSTOM_DAYS
  nextDue         DateTime
  lastCompletedAt DateTime?
  status          PmScheduleStatus // ACTIVE | PENDING_APPROVAL | PAUSED | CANCELLED
  requiresShutdown Boolean @default(false)
  assignedToId    String?        // optional default assignee
  buildingId      String         // denormalized for scope
  // approval / reschedule fields
  pendingChange   Json?          // proposed nextDue + reason
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  // relations
}

enum PmScheduleStatus {
  ACTIVE
  PENDING_APPROVAL
  PAUSED
  CANCELLED
}

enum FrequencyType {
  DAILY
  WEEKLY
  MONTHLY
  QUARTERLY
  YEARLY
  CUSTOM_DAYS
}
```

- Index penting: `(nextDue, status)`, `(assetId)`, `(buildingId, status)`, `(templateId)`.
- Soft-delete tidak wajib di fase 1; gunakan `isActive` / `CANCELLED`.

---

## Permission Codes (usulan final — sesuaikan matrix)

| Code                    | Deskripsi                              |
|-------------------------|----------------------------------------|
| `pm:read`               | Lihat template & jadwal dalam scope    |
| `pm:template-manage`    | CRUD template + items                  |
| `pm:schedule-create`    | Buat jadwal baru                       |
| `pm:schedule-update`    | Ubah jadwal (Supervisor → pending)     |
| `pm:schedule-approve`   | Approve / reject perubahan jadwal      |
| `pm:reschedule`         | Reschedule + alasan wajib              |
| `pm:generate`           | Trigger / izinkan auto-generate WO     |

Role matrix mengikuti tabel di Target State. Seed via migration idempotent (pola `20261226000100_wo_permissions`).

---

## Endpoint (draft)

| Method | Path                                      | Izin                     | Keterangan                          |
|--------|-------------------------------------------|--------------------------|-------------------------------------|
| GET    | `/api/pm/templates`                       | `pm:read`                | List + filter                       |
| POST   | `/api/pm/templates`                       | `pm:template-manage`     | Create                              |
| GET    | `/api/pm/templates/:id`                   | `pm:read`                | Detail + items                      |
| PATCH  | `/api/pm/templates/:id`                   | `pm:template-manage`     | Update (strict)                     |
| GET    | `/api/pm/schedules`                       | `pm:read`                | List / calendar / overdue query     |
| POST   | `/api/pm/schedules`                       | `pm:schedule-create`     | Create dari template                |
| GET    | `/api/pm/schedules/:id`                   | `pm:read`                | Detail (404 out-of-scope)           |
| PATCH  | `/api/pm/schedules/:id`                   | `pm:schedule-update`     | Update → mungkin PENDING_APPROVAL   |
| POST   | `/api/pm/schedules/:id/reschedule`        | `pm:reschedule`          | Body: nextDue + reason (required)   |
| POST   | `/api/pm/schedules/:id/approve`           | `pm:schedule-approve`    | Approve pending change              |
| POST   | `/api/pm/schedules/:id/reject`            | `pm:schedule-approve`    | Reject + reason                     |
| POST   | `/api/pm/generate-due`                    | `pm:generate` (atau internal job) | Generate WO untuk yang due     |

Semua write: Zod `.strict()`, transaksi, STALE → 409.  
DTO: omit field sensitif sesuai permission (ikuti pola `wo:cost-read`).

---

## Workflow & Aturan Kunci

1. **Template → Schedule**  
   Supervisor/Admin memilih asset + template → hitung `nextDue` awal → status `ACTIVE` (atau `PENDING_APPROVAL` jika policy mengharuskan).

2. **Reschedule**  
   Wajib `reason`. Supervisor → `PENDING_APPROVAL` + simpan proposed change. Chief approve → terapkan. BM ikut jika `requiresShutdown` / operational impact.

3. **Auto-generate WO**  
   Job (atau endpoint terlindungi) mencari `status = ACTIVE AND nextDue <= now()`.  
   Untuk tiap baris: buat WO via service WO (asal `PM`, link `pmScheduleId`), update `lastCompletedAt` / majukan `nextDue` sesuai frekuensi **hanya setelah WO berhasil dibuat** (atau setelah WO close — keputusan desain; dokumentasikan pilihan).  
   Idempotensi: jangan generate dua kali untuk window yang sama (unique constraint atau lock).

4. **Asset guard**  
   Sebelum create/update schedule: cek status asset. `OUT_OF_SERVICE` | `RETIRED` → 409.

5. **Concurrency**  
   Mutasi status pakai `updateMany({ where: { id, status: expected } })`; `count === 0` → 409 STALE.

---

## UI Routes

| Route                         | Tujuan                                      |
|-------------------------------|---------------------------------------------|
| `/maintenance`                | Queue / list + tabs: Upcoming, Overdue, Calendar |
| `/maintenance/templates`      | Daftar template                             |
| `/maintenance/templates/new`  | Form template + items                       |
| `/maintenance/templates/[id]` | Detail / edit template                      |
| `/maintenance/schedules/[id]` | Detail jadwal + history + reschedule        |

- Filter: building, family, equipment type, status, date range.  
- Calendar view: filter gedung + family.  
- Mobile-friendly list untuk teknisi (hanya assigned).  
- Semua waktu tampil WIB.

---

## Tests (minimal set)

**Security / Authz (wajib real path):**
- PM-AUTHZ-001 … : setiap permission code positif + negatif.
- PM-SCOPE-001 … : Admin/Chief global; BM building; Supervisor team; Teknisi own only; out-of-scope → 404.
- PM-RBAC-001 … : matrix role × action.

**Integration:**
- Create template + items.
- Create schedule dari template; tolak asset RETIRED/OUT_OF_SERVICE.
- Reschedule Supervisor → PENDING → Chief approve/reject.
- Shutdown schedule → butuh BM.
- Generate due → WO tercipta, `nextDue` maju, idempotent.
- Concurrent update → 409 STALE.
- Overdue query benar.

Tambahkan file test ke `package.json` `test:integration` bila perlu.

---

## Urutan Implementasi yang Disarankan

1. Prisma schema + migration (tabel + index) + permission seed migration.  
2. `npx prisma migrate deploy` + `prisma generate`; verifikasi count.  
3. Permission constants + ROLE matrix + access-control hooks.  
4. Zod schemas (satu file).  
5. Service layer (`lib/pm/…`) — list/get/create/update/reschedule/approve/generate.  
6. API routes.  
7. UI pages (list → detail → form → calendar).  
8. Job/trigger generate-due (bisa on-demand dulu, lalu cron).  
9. Asset guard + WO create hook.  
10. Tests security + integration.  
11. `tsc`, lint, build, grep clean.  
12. Deploy note + session refresh reminder.

---

## Catatan Deploy & Operasional

- Jalankan `npx prisma migrate deploy` **sekali** per environment sebelum `next start`.  
- Setelah permission migration: re-login / revoke session agar `pm:*` masuk session.  
- Jangan `db push`. Jangan migrate di `next start`.  
- Dev: pastikan `package.json` `dev`/`build` sudah `prisma generate && …` (sudah dari WO).  
- Jika dev server lama masih cache Prisma client tanpa model PM → hapus `.next` + restart.

## Catatan Implementasi

- **Generate WO**: `nextDue` dimajukan di transaksi yang sama dengan pembuatan WO (memanggil `createWoFromPmTx` di `lib/work-orders/service.ts`), bukan menunggu WO close. Jika WO untuk window `(pm_schedule_id, pm_due_date)` sudah ada, generate dianggap skip idempotent dan `nextDue` tetap dimajukan. `lastCompletedAt` diisi dari lifecycle WO, bukan dari generate.
- **Permission**: migration `20261226000300_pm_permissions` menambah 7 code `pm:*` dan role grant idempotent. Setelah deploy, user wajib re-login / refresh session.
- **Migration**: jalankan `npx prisma migrate deploy` sekali sebelum app start; jangan di `next start`.

---

## Definition of Done (checklist)

- [ ] Migration PM tables + `pm:*` permissions applied; `migrate status` up to date.  
- [ ] Semua endpoint + UI route di atas berfungsi sesuai role/scope.  
- [ ] Auto-generate WO dari due schedule bekerja dan idempotent.  
- [ ] Asset OUT_OF_SERVICE/RETIRED ditolak.  
- [ ] Reschedule + approval flow (Supervisor → Chief, shutdown → BM) benar.  
- [ ] Zod `.strict()` di semua write schema.  
- [ ] Authz + integration tests hijau (real DB path).  
- [ ] `tsc`, lint (0 error), build pass.  
- [ ] Tidak ada literal permission legacy di app/lib.  
- [ ] Dokumen ini + catatan deploy tersimpan; tree siap review (tidak di-commit oleh agent).

---

*Dokumen ini adalah kontrak implementasi. Setiap deviasi material (permission set, status machine, generate timing) harus dicatat dan disetujui sebelum merge.*
