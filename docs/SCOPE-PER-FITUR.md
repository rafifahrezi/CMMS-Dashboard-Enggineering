# Scope Otorisasi per Fitur — CMMS Engineer.PU

Dokumen ini menjabarkan cakupan fitur, aturan scope, dan hak akses per role untuk 8 menu sidebar, berdasarkan `ERD.md` (Asset Foundation).

**Role:** Admin Engineering, Chief Engineering, Building Manager, Supervisor Teknik, Petugas Teknik.

**Catatan sumber:** ERD saat ini hanya mencakup **Asset + master lokasi**. Fitur lain belum punya tabel, sehingga tabel minimal yang dibutuhkan ditulis sebagai usulan (bukan skema final).

## Legenda Scope

| Scope | Arti |
|---|---|
| **Own** | Data milik atau ditugaskan ke dirinya |
| **Tim** | Gedung (dan opsional equipment_family) yang ditetapkan ke user |
| **Gedung** | Gedung yang ditugaskan ke user |
| **All** | Semua gedung |

---

## Dimensi Scope yang Tersedia dari ERD

| Dimensi | Kolom | Catatan |
|---|---|---|
| Gedung | `assets.building_id` | 8 gedung. Dimensi utama untuk scope role |
| Lantai / Ruang | `floor_id`, `room_id` | `room_id` nullable, jadi aset tanpa ruang tetap harus muncul di scope lantai |
| Kategori | `category_id` | 6 kategori. Cocok untuk spesialisasi teknisi |
| Tipe / family | `equipment_type_id`, `equipment_family` | 54 tipe. Cocok untuk template PM dan kompatibilitas part |
| Status | `AssetStatus` | ACTIVE, OUT_OF_SERVICE, RETIRED |
| Divisi | `division_id` | Hanya 1 baris, jangan dipakai untuk scope dulu |

**Definisi scope "Tim":** ERD belum punya konsep tim. Definisikan Tim sebagai **gedung + opsional equipment_family** lewat tabel `user_buildings(user_id, building_id)` dan `user_families(user_id, equipment_family)` (opsional).

---

## 1. Asset Management (`/assets`)

**Tabel:** sudah ada (`assets` plus 6 master).

**Cakupan fitur:**

- List dan detail aset, dengan filter gedung, lantai, ruang, kategori, tipe, dan status.
- Pencarian `asset_code` dan `no_asset` (keduanya sudah terindeks).
- Detail teknis: manufacturer, model, serial_number, installation_date.
- Tambah dan ubah aset, import massal (`import-assets.ts`), export, dan cetak QR.
- Ubah status aset.
- Tab riwayat aset (PM dan WO) setelah modul itu ada.

**Aturan scope:**

- `asset_code` tidak boleh diubah setelah dibuat.
- Lantai harus milik gedung yang dipilih dan ruang harus milik lantai itu. Validasi di aplikasi karena ERD tidak menjaminnya (catatan DBA no. 1).
- Aset RETIRED menjadi read-only dan tidak bisa dipilih di WR atau WO baru.
- Tidak ada hard delete, pakai status RETIRED.
- Alur status:
  - ACTIVE → OUT_OF_SERVICE: Supervisor.
  - → RETIRED: Chief approve.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | CRUD, import, export |
| Chief | All | CRUD, approve RETIRED, export |
| Building Manager | Gedung | Lihat, export |
| Supervisor | Tim | Lihat, tambah, ubah, OUT_OF_SERVICE |
| Petugas | Aset di WO miliknya, scan QR | Lihat saja |

---

## 2. Maintenance (`/maintenance`, PM)

**Tabel baru:** `pm_templates` (per `equipment_type_id`), `pm_template_items` (checklist), `pm_schedules` (asset_id, frekuensi, next_due, status).

**Cakupan fitur:**

- Template PM per tipe peralatan, bukan per aset. Dengan 54 tipe ini jauh lebih hemat daripada 1.247 aset.
- Jadwal PM per aset, hasil generate dari template.
- Kalender PM, dengan filter gedung dan family.
- Auto-generate WO saat jatuh tempo.
- Daftar PM terlambat (overdue).
- Penjadwalan ulang, dengan alasan wajib diisi.

**Aturan scope:**

- Aset OUT_OF_SERVICE atau RETIRED tidak boleh dijadwalkan.
- Perubahan jadwal oleh Supervisor masuk status "diajukan" sampai Chief approve.
- Jadwal yang butuh shutdown atau mengganggu operasional butuh persetujuan Building Manager.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | Template dan jadwal (setup) |
| Chief | All | CRUD, approve jadwal |
| Building Manager | Gedung | Lihat, approve jadwal yang mengganggu operasional |
| Supervisor | Tim | Buat dan ubah jadwal (diajukan) |
| Petugas | Own | Lihat jadwal tugasnya |

---

## 3. Work Request (`/work-request`)

**Tabel baru:** `work_requests` (requester_id, building_id, floor_id, room_id, `asset_id` **nullable**, deskripsi, prioritas, status), `wr_attachments`.

**Cakupan fitur:**

- Form laporan dengan lokasi wajib dan aset opsional. Keluhan seperti "AC bocor di ruang X" bisa masuk walau aset belum teridentifikasi.
- Lampiran foto.
- Triase: approve, tolak (alasan wajib), atau gabung dengan WR duplikat.
- Konversi ke WO.
- Status: NEW → APPROVED/REJECTED → CONVERTED.

**Aturan scope:**

- Lokasi WR dibatasi pada gedung yang dimiliki pembuatnya.
- WR yang sudah CONVERTED terkunci.
- Pembuat tidak boleh approve WR miliknya sendiri.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | Lihat, koreksi data |
| Chief | All | Lihat, approve, export |
| Building Manager | Gedung | Buat, approve |
| Supervisor | Tim | Buat, triase, konversi ke WO |
| Petugas | Own | Buat laporan temuan, lihat miliknya |

---

## 4. Work Order (`/work-order`)

**Tabel baru:** `work_orders` (tipe PM/CM/inspeksi, `asset_id`, `wr_id` nullable, `pm_schedule_id` nullable, assignee, prioritas, status, biaya), `wo_tasks`, `wo_parts_used`, `wo_attachments`, `wo_status_logs`.

**Cakupan fitur:**

- Buat WO dari WR, dari PM, atau manual.
- Assign ke petugas.
- Eksekusi: checklist, foto sebelum dan sesudah, catatan, pemakaian part.
- Alur status: OPEN → ASSIGNED → IN_PROGRESS → WAITING_PART → DONE → VERIFIED → CLOSED.
- Verifikasi oleh Supervisor, lalu close.
- Riwayat status lengkap.

**Aturan scope:**

- Simpan `building_id` di WO sebagai snapshot dari aset, supaya filter scope tidak perlu join.
- WO hanya untuk aset ACTIVE atau OUT_OF_SERVICE.
- Pemakaian part otomatis mengurangi stok.
- WO CLOSED terkunci, koreksi hanya oleh Chief atau Admin dengan alasan.
- Approval bertingkat berdasarkan biaya, dengan batas dari Master Data.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | Lihat, koreksi data (tanpa eksekusi) |
| Chief | All | Buat, ubah, approve, koreksi closed |
| Building Manager | Gedung | Lihat, approve biaya besar atau shutdown |
| Supervisor | Tim | Buat, assign, verifikasi, close WO normal |
| Petugas | Own (assigned) | Update status, checklist, foto, part, submit selesai |

---

## 5. Inventory (`/inventory`)

**Tabel baru:** `spare_parts` (kode, nama, satuan, min_stock), `stock_balances` (part_id, **building_id**, qty), `stock_movements` (IN, OUT, ADJUST, referensi WO), `part_equipment_types` (kompatibilitas ke `equipment_types`), `purchase_requests`.

**Cakupan fitur:**

- Master part dan stok per gedung.
- Mutasi stok: masuk, keluar (otomatis dari WO), dan adjustment.
- Stock opname.
- Peringatan stok di bawah minimum.
- Purchase request dan approval.

**Aturan scope:**

- Stok dikelola per gedung, jadi scope stok mengikuti `building_id`.
- Stok tidak boleh minus.
- Adjustment wajib alasan dan approval Chief.
- Petugas tidak boleh mengubah stok langsung, hanya lewat WO.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | CRUD master part |
| Chief | All | Approve adjustment dan PR, export |
| Building Manager | Gedung | Lihat, approve pembelian di atas batas |
| Supervisor | Tim | Request part, stock opname |
| Petugas | Stok gedungnya (lihat) | Pakai part hanya lewat WO |

---

## 6. Report (`/report`)

**Tabel:** tidak ada tabel baru, hanya membaca data modul lain.

**Cakupan laporan:**

- Aset: jumlah per gedung, status, kategori, dan tipe (bisa langsung dibuat dari ERD sekarang, lihat catatan DBA no. 4).
- WO: jumlah dan penyelesaian, backlog, waktu respon dan penyelesaian (MTTR).
- PM: kepatuhan jadwal (compliance) dan daftar overdue.
- Inventory: pergerakan stok dan stok kritis.
- Biaya perawatan per gedung dan per aset.
- Aset dengan kerusakan berulang.
- Kinerja petugas.

**Aturan scope:**

- Filter wajib: periode, gedung. Opsional: lantai, kategori, tipe.
- Semua query laporan melewati filter scope role yang sama dengan modul asalnya.
- Export dicatat di audit log.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All + audit log | Lihat, export |
| Chief | All | Lihat, export |
| Building Manager | Gedung | Lihat, export |
| Supervisor | Tim | Lihat, export |
| Petugas | Own (kinerja pribadi) | Lihat |

---

## 7. Master Data (`/master-data`)

**Tabel:** sudah ada (`buildings`, `floors`, `rooms`, `asset_categories`, `equipment_types`, `divisions`). Tambahan nanti: prioritas, SLA, vendor, template checklist, batas approval.

**Cakupan fitur:** CRUD enam master di atas, dengan hierarki lokasi gedung → lantai → ruang.

**Aturan scope:**

- Semua FK RESTRICT, jadi master yang masih dipakai aset tidak bisa dihapus. Pakai nonaktif (`status` atau `is_active`).
- Constraint unik:
  - `building_code`, `category_code`, `equipment_type_code`, dan `division_code` unik secara global.
  - `floor_code` unik per gedung.
  - `room_name` unik per lantai.
- Menonaktifkan gedung atau lantai yang masih punya aset ACTIVE harus ditolak atau diberi peringatan.
- Perubahan pada data yang sudah dipakai dicatat di audit log.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | CRUD penuh |
| Chief | All | Lihat, ubah SLA, prioritas, checklist |
| Building Manager | Gedung | Lihat |
| Supervisor | Tim | Lihat |
| Petugas | Tidak ada menu | Dropdown tetap terbaca |

---

## 8. User Management (`/users`)

**Tabel baru:** `users`, `roles`, `role_permissions`, `user_buildings`, `user_families` (opsional), `audit_logs`.

**Cakupan fitur:**

- CRUD user dan penetapan role.
- Penetapan scope: pilih gedung (dan family) per user.
- Aktif/nonaktif user, reset password.
- Log login dan perubahan akses.

**Aturan scope:**

- Role Supervisor, Petugas, dan Building Manager wajib punya minimal 1 gedung. Chief dan Admin bisa All.
- Admin tidak boleh menaikkan role sendiri atau menonaktifkan dirinya sendiri.
- User tidak dihapus, hanya dinonaktifkan, supaya histori WO tetap utuh.
- Setiap perubahan role atau scope masuk audit log.

| Role | Scope data | Aksi |
|---|---|---|
| Admin | All | CRUD penuh |
| Chief | All | Lihat, usul user baru |
| Building Manager | Gedung | Lihat |
| Supervisor / Petugas | Tidak ada | Hanya profil sendiri |

---

## Celah di ERD yang Memengaruhi Scope

1. **Belum ada tabel `users` dan `user_buildings`.** Tanpa ini scope tidak bisa diterapkan. Tabel ini yang pertama harus dibuat.
2. **Lokasi aset redundan** (`building_id`, `floor_id`, `room_id`). Kalau tidak konsisten, aset bisa lolos atau terlewat dari filter gedung. Pakai `building_id` sebagai kolom filter scope dan validasi konsistensinya saat simpan.
3. **Divisi hanya 1 baris**, jadi belum bisa jadi dimensi scope.
4. **Query scope butuh index komposit** `(building_id, status)` di `assets`, sesuai catatan DBA no. 4.

## Asumsi & Risiko

- Nama kolom dan status tabel baru hanya usulan minimal, bukan skema final.
- Stok per gedung dan "Tim = gedung + family" adalah asumsi. Konfirmasi sebelum dikunci.
- Risiko utama: kalau scope hanya dicek di UI dan bukan di query backend, data gedung lain bisa bocor lewat API.
