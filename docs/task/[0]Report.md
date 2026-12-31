# Rencana Implementasi: Report (`/report`) — Engineer.PU

Fitur 6 dari `SCOPE-PER-FITUR.md`. Stack: Next.js 16 (App Router), React 19, Prisma 7, PostgreSQL.
Dibangun di atas rencana Asset, Work Request, Work Order, Master Data, dan User Management. Pola izin mengikuti `work-order.md` bagian 0–1 (izin dari DB).

**Prinsip:** Report **hanya membaca**. Tidak ada tabel baru, tidak ada tulis ke data modul lain. Semua laporan memakai scope yang sama dengan modul asalnya.

**Tujuan selesai (dari roadmap):** setiap laporan bisa dijalankan dan hasilnya mengikuti scope role.

**Catatan jujur tentang data:** laporan hanya bermakna kalau datanya ada. Setiap laporan harus punya tampilan "belum ada data pada periode ini", dan tidak boleh menampilkan `0%` atau angka kosong yang menyesatkan.

**Prasyarat:**
1. User Management langkah 1–3 (sesi, `auth`, `audit`, `lib/api.ts`), dan halaman audit untuk Admin.
2. Asset langkah 1–3, Work Request langkah 1–3, Work Order langkah 0–4 (termasuk `wo:*`).
3. Pekerjaan izin `report:*` (Fase 0).
4. Inventory hanya untuk Fase 5. Fase 1–4 tidak menunggunya.
5. `lib/csv.ts` dan `lib/audit.ts` sudah ada (dari rencana WR dan User Management).

Repo belum diperiksa. Cek nama helper scope yang sebenarnya (`assetScope`, `wrScope`, `woScope`), mekanisme `hasPermission`, dan apakah ada library chart di `package.json`.

---

## 1. Perbedaan terhadap SCOPE-PER-FITUR.md

| Di dokumen | Keputusan | Alasan |
|---|---|---|
| "Semua query laporan melewati filter scope role yang sama dengan modul asalnya" | Query agregasi ditulis **di dalam folder modul asal** (`lib/work-orders/reports.ts`, dst.), memakai helper scope modul itu sendiri. `lib/reports/` hanya mengorkestrasi | Aturan "satu gerbang" tiap modul tetap utuh. Scope tidak mungkin terlewat karena helper-nya sama. |
| Filter wajib: periode, gedung | `from`, `to` wajib (maks. **366 hari**). `buildingId` wajib berisi id gedung **atau `ALL`**. `ALL` berarti seluruh gedung dalam scope user | Admin dan Chief tetap harus memilih. `ALL` tidak pernah melebihi scope. |
| Aset: jumlah per gedung, status, kategori, tipe | **Potret saat ini** (tidak ada riwayat status aset). Periode hanya dipakai untuk kolom "ditambah" dan "dipensiunkan" | Tidak ada tabel riwayat status aset. Mengarang tren historis akan menyesatkan. |
| WO: waktu respon dan MTTR | Definisi dikunci di bagian 4. Ditampilkan **rata-rata, median, dan P90**, bukan rata-rata saja | Durasi perbaikan condong ke kanan. Satu WO macet merusak rata-rata. |
| PM: compliance dan overdue | Dihitung dari **tabel `work_orders`** (tipe `PM`, `due_at`, `done_at`). Tidak membaca tabel jadwal PM | Tidak terikat ke skema PM. Konsekuensinya: jadwal yang gagal membuat WO tidak terhitung (lihat risiko). |
| Biaya perawatan | Jumlah `actual_cost` WO `CLOSED`, dikelompokkan per `closed_at`. Wajib `wo:cost-read`. WO tanpa biaya **dihitung terpisah** | Biaya manual dan sering kosong. Menjumlah diam-diam membuat total tampak lengkap padahal tidak. |
| Kerusakan berulang | WO `CM` tidak dibatalkan per aset dalam periode, batas bawah bisa diatur (bawaan 3) | "Berulang" tidak didefinisikan di SCOPE. |
| Kinerja petugas | Metrik per orang, **tanpa skor gabungan atau peringkat**. Data sedikit (n < 5) diberi tanda. Petugas hanya melihat dirinya | Skor tunggal mudah disalahgunakan, dan jenis pekerjaan tiap orang berbeda. |
| Admin: "All + audit log" | Kartu "Log audit" di halaman Report yang **menautkan ke halaman audit yang sudah ada**. Tidak ada query audit baru | Hindari dua penampil audit. |
| Petugas: "Own (kinerja pribadi)" | Kode izin sendiri `report:read-self`, hanya laporan `performance` | Petugas tidak boleh menjalankan laporan agregat lain. |
| Tidak disebut | Ringkasan **Work Request** (volume, status, waktu triase) | WR tercantum sebagai dependensi di roadmap. |
| "Export dicatat di audit log" | Audit ditulis **sebelum** file dikembalikan. Gagal audit berarti tidak ada file. Laporan sensitif (`performance`, `cost`) juga dicatat saat dilihat | Export tanpa jejak adalah kebocoran data. |
| Inventory | **Fase terakhir dan bersyarat.** Skemanya belum ada | Nama tabel Inventory di SCOPE hanya usulan. Lihat Fase 5. |

---

## 2. Katalog laporan

| Key | Isi | Sumber | Izin sumber yang dicek |
|---|---|---|---|
| `assets-summary` | Aset per gedung × status, per kategori, per tipe. Ditambah dan dipensiunkan dalam periode | `assets` | `asset:list` |
| `wr-summary` | Volume WR, status, prioritas, waktu triase, antrean `NEW` yang menua | `work_requests` | `wr:read` |
| `wo-summary` | WO dibuat, ditutup, dibatalkan, tepat waktu. Per tipe, prioritas, gedung, dan tren | `work_orders` | `wo:read` |
| `wo-backlog` | WO belum ditutup pada akhir periode, umur, dan terlambat saat ini | `work_orders` | `wo:read` |
| `wo-times` | Waktu respon, waktu pengerjaan, MTTR | `work_orders` | `wo:read` |
| `pm-compliance` | Kepatuhan jadwal PM | `work_orders` | `wo:read` |
| `pm-overdue` | Daftar WO PM terlambat | `work_orders` | `wo:read` |
| `cost` | Biaya per gedung, per aset, per tipe WO | `work_orders` | `wo:read` + `wo:cost-read` |
| `repeat-failures` | Aset dengan kerusakan berulang | `work_orders` | `wo:read` |
| `performance` | Kinerja petugas (semua dalam scope, atau diri sendiri) | `work_orders` | `wo:read` |
| `inventory-movements`, `inventory-critical` | Pergerakan stok dan stok kritis | Inventory | Fase 5 |
| `audit-log` | Tautan ke penampil audit | — | izin audit yang sudah ada |

Setiap laporan mengembalikan bentuk yang sama:

```
{ data: { summary, tables: [{ name, columns, rows }], series? },
  meta: { reportKey, definitionVersion, generatedAt (UTC ISO), timezone: "Asia/Jakarta",
          period: { from, to }, filters, scope: { kind: "ALL"|"BUILDINGS"|"OWN", buildingCount },
          definitions: { metrik: "teks definisi" }, notes: ["..."] } }
```

`notes` memuat peringatan data, mis. "12 WO ditutup tanpa biaya, tidak masuk total" atau "Filter lantai memakai lokasi aset saat ini".

---

## 3. Fase 0: Izin `report:*` (izin dari DB)

Repo memakai izin dari DB (`ctx.permissions`, `hasPermission(auth, kode)`) dan fallback hanya untuk `asset.*` (menurut keterangan Anda). Kode `report:*` belum ada, jadi tanpa langkah ini semua role mendapat 403. Ikuti prosedur yang sama dengan `work-order.md` bagian 1.

### Hasil yang diharapkan

| Kode | Admin | Chief | BM | Supervisor | Petugas | Arti |
|---|---|---|---|---|---|---|
| `report:read` | ✅ | ✅ | ✅ | ✅ | ❌ | Menjalankan laporan sesuai scope |
| `report:read-self` | ❌ | ❌ | ❌ | ❌ | ✅ | Hanya laporan `performance` milik sendiri |
| `report:export` | ✅ | ✅ | ✅ | ✅ | ❌ | Export CSV |

Dan, di samping izin laporan, setiap laporan mensyaratkan izin sumbernya (kolom terakhir di bagian 2). Izin biaya memakai `wo:cost-read` yang sudah ada, tidak ada kode biaya baru. Jika suatu hari `wo:read` dicabut dari role tertentu, laporan WO ikut tertutup.

### Langkah

1. **Temukan (hanya baca):** definisi `hasPermission`, bentuk tabel izin role, saat `ctx.permissions` dibuat, nama helper scope tiap modul, dan nama kode izin penampil audit.
2. **Migrasi data idempotent** (`INSERT ... ON CONFLICT DO NOTHING`), isi sesuai tabel di atas. Bukan lewat `seed.ts`.
3. **Konstanta bertipe** `REPORT_PERMISSION_MATRIX` untuk uji. Dipakai uji, bukan `hasPermission`.
4. **Fail closed:** kode tak dikenal bernilai `false`. Tidak ada fallback, wildcard, atau bypass role.
5. **Sesi aktif tidak otomatis melihat izin baru** bila `ctx.permissions` dibangun saat login. Tulis langkah deploy: minta semua user login ulang. Jangan menghapus sesi otomatis.

---

## 4. Definisi metrik (dikunci, ada `definitionVersion`)

Semua tanggal dihitung dalam **Asia/Jakarta**. Periode `from`..`to` inklusif, diubah menjadi rentang UTC `[from 00:00 WIB, to+1 00:00 WIB)`. Pembagian dengan nol menghasilkan `null`, bukan `0`.

**Aset (`assets-summary`)**
- Potret saat laporan dibuat (`generatedAt`). Jumlah per gedung × status, kategori, tipe.
- "Ditambah" = `created_at` dalam periode. "Dipensiunkan" = `retired_at` dalam periode.
- Filter lantai, kategori, tipe dipakai langsung pada kolom aset.

**Work Request (`wr-summary`)**
- Kohor "dibuat" = `created_at` dalam periode. Rincian: status saat ini, prioritas.
- Waktu triase = `triaged_at − created_at`, untuk WR dengan `triaged_at` dalam periode. Rata-rata, median, P90.
- Antrean menua = jumlah WR `NEW` saat ini yang lebih tua dari 2 dan 7 hari.
- Filter kategori dan tipe lewat aset. WR tanpa aset **tidak ikut** saat filter itu dipakai, dan itu ditulis di `notes`.

**Work Order (`wo-summary`, `wo-backlog`, `wo-times`)**
- Kohor "dibuat" = `created_at` dalam periode. "Ditutup" = `closed_at` dalam periode. "Dibatalkan" = `cancelled_at` dalam periode.
- **Tepat waktu** = dari WO dengan `due_at` dan `done_at` dalam periode, persentase yang `done_at ≤ due_at`.
- **Belum ditutup pada waktu T** = `created_at ≤ T` dan (`closed_at` kosong atau `> T`) dan (`cancelled_at` kosong atau `> T`). T = akhir periode, atau sekarang bila periode belum berakhir. Ini bisa dihitung persis tanpa tabel riwayat.
- **Umur backlog** = T − `created_at`, ember: 0–7, 8–30, 31–90, lebih dari 90 hari.
- **Terlambat (hanya saat ini)** = `due_at < sekarang` dan status `OPEN`, `ASSIGNED`, `IN_PROGRESS`, `WAITING_PART`. Tidak ada versi historis karena status masa lalu tidak tersimpan di kolom WO.
- **Waktu respon** = `started_at − created_at`, untuk WO yang `started_at`-nya ada.
- **Waktu pengerjaan** = `done_at − started_at`.
- **MTTR** = `done_at − created_at`, hanya tipe **`CM`**, kohor `done_at` dalam periode. `done_at` adalah penyelesaian terakhir (berubah bila WO dikerjakan ulang). Waktu menunggu part **ikut terhitung**.
- Semua metrik waktu: rata-rata, median, P90, dan **n**. WO tanpa `started_at` dicatat di `notes`.
- WO `CANCELLED` tidak masuk metrik waktu dan kepatuhan, tetapi jumlahnya selalu ditampilkan.

**Kepatuhan PM (`pm-compliance`)**
- Populasi = WO `PM` tidak dibatalkan dengan `due_at` dalam periode **dan** `due_at ≤ sekarang`.
- Tepat waktu = `done_at ≤ due_at`. Terlambat selesai = `done_at > due_at`. Terlewat = belum selesai dan lewat `due_at`.
- Kepatuhan % = tepat waktu ÷ populasi. PM yang dibatalkan ditampilkan terpisah, supaya pembatalan tidak mempercantik angka.
- Rincian per gedung, tipe peralatan, dan family (lewat aset).

**PM terlambat (`pm-overdue`)**
- WO `PM` berstatus `OPEN`..`WAITING_PART` dengan `due_at < sekarang`. Urut hari keterlambatan terbanyak. Maksimum 200 baris.

**Biaya (`cost`)**
- WO `CLOSED` dengan `closed_at` dalam periode, memakai `actual_cost`. Per gedung memakai `building_id` snapshot WO. Per aset: 20 teratas (bawaan, maksimum 100). Per tipe WO.
- WO `CLOSED` tanpa `actual_cost` dihitung terpisah (`tanpaBiaya`) dan tidak dijumlahkan.
- Penjumlahan memakai `Decimal`, dikirim sebagai **string**. Biaya suku cadang menyusul setelah Inventory.

**Kerusakan berulang (`repeat-failures`)**
- WO `CM` tidak dibatalkan dengan `created_at` dalam periode, dikelompokkan per aset, `jumlah ≥ minCount` (bawaan 3, rentang 2–20). Menampilkan jumlah, tanggal pertama dan terakhir, dan 5 WO terakhir. Maksimum 100 aset.

**Kinerja petugas (`performance`)**
- Per petugas (berdasarkan `assignee_id` saat ini): **selesai** (`done_at` dalam periode), **tepat waktu %**, **tanpa pengerjaan ulang %** (selesai dengan `rework_count = 0`), median waktu pengerjaan, **sedang dikerjakan saat ini**.
- Keterbatasan: WO yang berpindah petugas dihitung untuk petugas terakhir.
- `n < 5` ditandai `lowSample`. Tanpa skor gabungan dan tanpa peringkat otomatis.
- Untuk Petugas (`report:read-self`) hasilnya selalu hanya dirinya, apa pun parameter yang dikirim.

**Filter lantai, kategori, tipe untuk laporan berbasis WO** diterapkan lewat **lokasi dan klasifikasi aset saat ini**, bukan snapshot. Peringatan itu ditulis di `notes`.

---

## 5. Arsitektur

```
prisma/migrations/<ts>_report_permissions/   data izin report:*
lib/reports/types.ts                         ReportFilter, ReportResult (hanya tipe, tanpa runtime)
lib/reports/schemas.ts                       zod (dipakai API dan form)
lib/reports/period.ts                        periodToUtcRange(), todayJakarta()   (pakai lib/dates.ts bila sudah ada)
lib/reports/stats.ts                         mean, percentile, rate (fungsi murni)
lib/reports/runner.ts                        transaksi read-only + timeout
lib/reports/registry.ts                      key → { title, needs, input, run, tables, definitions }
lib/reports/export.ts                        CSV + audit + batas baris
lib/assets/reports.ts                        assets-summary
lib/work-requests/reports.ts                 wr-summary
lib/work-orders/reports.ts                   wo-*, pm-*, cost, repeat-failures, performance
lib/inventory/reports.ts                     Fase 5 (oleh modul Inventory)
app/api/reports/route.ts                     GET katalog
app/api/reports/[key]/route.ts               GET laporan
app/api/reports/[key]/export/route.ts        GET CSV
app/report/**                                UI
```

### 5.1 Instruksi spesifik per file

**`lib/reports/schemas.ts`**
- `.strict()` pada semua skema. Skema dasar: `from` dan `to` (`YYYY-MM-DD`, tanggal valid, `from ≤ to`, rentang ≤ 366 hari), `buildingId` (`integer | "ALL"`), `floorId?`, `categoryId?`, `typeId?`. Skema tiap laporan = skema dasar `.extend({...}).strict()` (mis. `minCount`, `top`, `bucket`).
- `floorId` hanya boleh bersama `buildingId` berupa id tertentu, dan lantai harus milik gedung itu (422).
- Tidak ada parameter `buildingIds`, `userId`, atau `scope` dari klien.
- `bucket` ∈ `day | week | month`, jumlah ember maksimum 400.
- File ini tidak mengimpor apa pun yang hanya jalan di server, supaya form UI memakainya juga.

**`lib/reports/runner.ts`**
- `runReport(fn)` membuka `prisma.$transaction` interaktif dengan `isolationLevel: "RepeatableRead"`. Pernyataan pertama: `SET TRANSACTION READ ONLY`. Lalu `SET LOCAL statement_timeout = '10s'` (nilai konstan, bukan masukan pengguna).
- Alasannya: (1) bug laporan tidak bisa menulis, (2) semua angka dalam satu laporan konsisten (total = jumlah rincian), (3) kueri berat dihentikan.
- Timeout (`57014`) dipetakan ke 503 `REPORT_TIMEOUT` dengan pesan "persempit periode atau gedung".
- Fungsi laporan menerima `(tx, auth, filter)`.

**`lib/reports/registry.ts`**
- Objek per key: `{ title, needs: Kode[], input: ZodSchema, run, tables, definitions, definitionVersion, sensitive?: boolean }`.
- Key tidak dikenal → 404. Jangan memakai `key` dari URL untuk mengakses model atau file. Cari lewat objek registry.
- Katalog (`GET /api/reports`) hanya berisi laporan yang lolos **semua** `needs` untuk user itu.
- Laporan Inventory tidak didaftarkan sebelum Fase 5.

**`lib/reports/stats.ts`**
- `percentile(sorted, p)` dengan interpolasi linear, `mean`, `rate(n, d)` yang mengembalikan `null` bila `d = 0`. Fungsi murni dengan uji sendiri (bagian 9).
- Durasi dihitung di JavaScript dari kolom waktu yang diambil. Tidak ada `$queryRaw` untuk persentil. Jika himpunan melebihi **50.000** baris → 422 `TOO_MANY_ROWS` ("persempit filter").

**`lib/<modul>/reports.ts` (assets, work-requests, work-orders)**
- Satu-satunya tempat query agregasi tabel modul itu. Selalu `where: { AND: [scopeModul(auth), filter] }` dengan helper scope yang sama dengan modulnya. Jangan menyalin ulang logika scope.
- `buildingId = "ALL"` berarti tidak ada filter gedung tambahan (scope yang membatasi). `buildingId` berupa id di luar scope menghasilkan hasil kosong (irisan), konsisten dengan modul lain.
- Gunakan `groupBy` dan `aggregate` sebisa mungkin. Nama gedung/kategori/tipe/petugas diambil dengan **satu** query per dimensi, tanpa N+1.
- Uang: `Prisma.Decimal`, jangan `Number`. Serialisasi sebagai string.
- Jangan mengimpor `lib/reports/registry.ts` atau `runner.ts` (mencegah impor melingkar). Impor `types.ts` hanya sebagai tipe.
- Akses ke model modul lain lewat relasi Prisma (mis. `asset: { is: ... }`) boleh. Memanggil `prisma.<modelLain>.*` langsung tidak boleh.

**`lib/reports/export.ts`**
- Urutan: izin `report:export` → jalankan laporan (batas **50.000** baris, lebih → 422) → **tulis audit `REPORT_EXPORT`** (`entityType: "reports"`, `after`: key, filter, jumlah baris, tabel) → baru kembalikan CSV. Audit gagal berarti tidak ada file.
- CSV memakai `lib/csv.ts` (awalan `'` untuk sel berawalan `=`, `+`, `-`, `@`, tab, CR; BOM UTF-8). Satu file = satu tabel (`?table=` bernama, bawaan tabel pertama).
- Laporan `cost` hanya bisa diexport bila `wo:cost-read` terpenuhi (sudah dijamin oleh `needs`).
- Nama file: `report-{key}-{from}_{to}.csv`. `Cache-Control: no-store`.

**`app/api/reports/**/route.ts`**
- Di Next 16, `params` adalah `Promise`: `const { key } = await params`. Pola: `parse zod → auth → izin → runReport → Response.json()`.
- Hanya `GET`. Method lain otomatis 405. Tanpa `Cache-Control` publik (`private, no-store`).
- Laporan `sensitive` (`performance`, `cost`) menulis audit `REPORT_VIEW` (key, filter) setiap dijalankan.

**Perilaku Petugas**
- Hanya `report:read-self`. Katalog berisi satu entri (`performance`). Menjalankan key lain → 403. Pada `performance`, filter selalu dipaksa ke `assignee_id = auth.userId` di dalam fungsi modul, bukan di route.

**UI (`app/report/**`)**
- Halaman menampilkan katalog, bilah filter (periode dengan preset bulan ini, bulan lalu, 30 hari, kuartal ini; gedung dengan opsi "Semua gedung saya"; lantai, kategori, tipe), hasil sebagai tabel + grafik sederhana, tombol export, dan `definitions` sebagai keterangan.
- Filter disimpan di URL. Hasil dimuat lewat Server Component dengan `Suspense` karena kueri bisa lambat.
- Grafik: pakai library chart yang **sudah ada** di `package.json`. Jika tidak ada, cukup tabel dan batang CSS. Jangan menambah paket.
- Tampilkan "Dibuat pada {waktu WIB}", status kosong yang jelas, dan semua `notes`. Angka `null` tampil sebagai "—", bukan 0.
- Tidak ada agregasi di sisi klien dari data mentah.

---

## 6. Daftar route (REST)

Prefix `/api`. Sukses: `{ "data": ..., "meta": ... }`. Error: `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Izin | Fungsi |
|---|---|---|---|
| GET | `/api/reports` | `report:read` atau `report:read-self` | Katalog laporan yang boleh dijalankan user ini. |
| GET | `/api/reports/:key` | `report:read` (Petugas: `report:read-self`, hanya `performance`) + izin sumber | Jalankan laporan. Query: `from`, `to`, `buildingId`, `floorId?`, `categoryId?`, `typeId?`, parameter khusus laporan. |
| GET | `/api/reports/:key/export` | `report:export` + izin sumber | CSV. Query sama + `table?`. Tercatat di audit. |

Tidak ada `POST`, `PUT`, `PATCH`, atau `DELETE`. Laporan tidak mengubah apa pun.

### Kode status

| Status | Kapan |
|---|---|
| 200 | Sukses (juga bila hasilnya kosong) |
| 401 | Tidak login atau sesi habis |
| 403 | Tanpa `report:*` atau tanpa izin sumber, atau Petugas meminta laporan selain `performance` |
| 404 | `key` tidak dikenal |
| 422 | Parameter tidak valid, periode > 366 hari, lantai bukan milik gedung, `TOO_MANY_ROWS` |
| 503 | `REPORT_TIMEOUT` |

---

## 7. Fase dan urutan kerja

| Fase | Isi | Selesai kalau |
|---|---|---|
| 0. Izin | Migrasi data `report:*`, matriks, uji lewat sesi nyata | `hasPermission` cocok persis dengan bagian 3 |
| 1. Infrastruktur + aset | `schemas`, `period`, `stats`, `runner`, `registry`, route katalog/jalankan, `assets-summary` | Aset per gedung cocok dengan hitungan manual, scope BM terbukti |
| 2. WR dan WO | `wr-summary`, `wo-summary`, `wo-backlog`, `wo-times` | Angka cocok dengan data fixture dan dengan hitungan di list modul |
| 3. PM, biaya, berulang, kinerja | `pm-compliance`, `pm-overdue`, `cost`, `repeat-failures`, `performance` | Semua definisi bagian 4 teruji, Petugas hanya melihat dirinya |
| 4. Export, audit, UI | Export CSV, `REPORT_VIEW`/`REPORT_EXPORT`, halaman `/report` | Export tanpa audit tidak menghasilkan file |
| 5. Inventory (bersyarat) | `inventory-movements`, `inventory-critical` oleh modul Inventory | Hanya dikerjakan setelah skema Inventory ada |
| 6. Nanti | Riwayat status aset, laporan terjadwal, PDF, biaya suku cadang | — |

### Fase 5: kontrak untuk Inventory

Rencana Inventory belum ada, dan nama tabel di SCOPE (`spare_parts`, `stock_balances` per gedung, `stock_movements` dengan jenis `IN`/`OUT`/`ADJUST` dan referensi WO) hanyalah usulan. Karena itu:
- Agen **membaca skema Inventory yang sebenarnya** dulu, lalu menulis `lib/inventory/reports.ts` dengan scope Inventory sendiri (stok per gedung).
- `inventory-movements`: total masuk, keluar, dan penyesuaian per gedung dan per part dalam periode. `inventory-critical`: saldo saat ini ≤ `min_stock` per gedung (potret saat ini).
- Izin sumbernya adalah kode baca Inventory dari rencana Inventory. Daftarkan ke registry hanya setelah kodenya ada di DB dan masuk matriks uji.
- Jika Inventory belum ada, lewati fase ini. Laporan lain tidak terpengaruh.

---

## 8. Kinerja dan konsistensi

- Data kecil (ribuan WO per tahun). Jangan menambah tabel ringkasan, materialized view, atau cache lintas user.
- **Ukur dulu, baru tambah index.** Buat 50.000 WO sintetis di **database test**, jalankan tiap laporan dengan periode terlebar, dan catat waktunya. Target: setiap laporan ≤ 1 detik. Jika ada yang melebihi 300 ms, laporkan hasil `EXPLAIN` dan usulkan index (kandidat: `work_orders (building_id, created_at)`, `(building_id, closed_at)`, `(building_id, done_at)`, `(type, due_at)`). Menambah index memerlukan persetujuan user dan satu migrasi terpisah.
- Hasil tidak di-cache. Laporan bergantung pada user dan scope, dan data berubah terus.
- Kueri untuk satu laporan berjalan dalam satu transaksi `RepeatableRead` supaya angka tidak saling bertentangan.

---

## 9. Pengujian

Pakai runner yang sudah ada (jika belum, Vitest), **database test terpisah**, dan fixture dengan dua gedung (A dan B), tiga petugas, dan WO dengan nilai yang diketahui. Uji izin harus melewati jalur nyata (login → `ctx.permissions` → `hasPermission`), bukan memalsukan izin. Wajib lulus:

**Izin**
1. Matriks 5 role × 3 kode `report:*` sama persis dengan bagian 3. Kode tak dikenal → false.
2. Petugas: katalog hanya `performance`. Key lain → 403. Admin, Chief, BM, Supervisor: katalog sesuai izin sumber.
3. Mencabut `wo:cost-read` dari satu role menghilangkan `cost` dari katalog role itu.
4. Tidak ada fallback untuk `report:*`.

**Scope**
5. Supervisor gedung A: tidak ada angka gedung B di laporan mana pun, termasuk `buildingId=ALL`.
6. `buildingId` berupa gedung B oleh Supervisor A → hasil kosong, bukan error dan bukan data B.
7. BM: hanya gedungnya. Admin dan Chief: semua.
8. Petugas: `performance` hanya dirinya, meski parameter lain dikirim. Petugas lain tidak terlihat.
9. Parameter `buildingIds`, `userId`, atau `scope` dari klien → 422.
10. Kerusakan berulang dan biaya per gedung memakai `building_id` snapshot WO. Aset dipindahkan gedung tidak mengubah hasil WO lama.

**Parameter dan waktu**
11. `from > to`, rentang 367 hari, tanggal tidak valid, `floorId` bukan milik gedung → 422.
12. Batas hari WIB: WO dibuat pukul 17:30 UTC masuk ke hari **berikutnya** menurut WIB. Akhir bulan dan tahun kabisat benar.

**Definisi metrik (fixture dengan nilai yang diketahui)**
13. `assets-summary`: jumlah per gedung × status cocok. "Ditambah" dan "dipensiunkan" memakai `created_at` dan `retired_at`.
14. `wo-summary`: dibuat, ditutup, dibatalkan, dan tepat waktu cocok. WO `CANCELLED` tidak masuk metrik waktu tetapi jumlahnya tampil.
15. `wo-backlog`: WO yang dibuat sebelum T dan ditutup setelah T masih dihitung terbuka pada T. Ember umur benar di batasnya. "Terlambat" hanya memakai status saat ini.
16. `wo-times`: respon, pengerjaan, dan MTTR cocok (mean, median, P90, n). MTTR hanya `CM`. WO tanpa `started_at` dicatat di `notes`, bukan dihitung 0.
17. `pm-compliance`: tepat waktu, terlambat selesai, terlewat, dan dibatalkan cocok. PM yang belum jatuh tempo tidak masuk populasi. Persentase `null` bila populasi 0.
18. `pm-overdue`: hanya status `OPEN`..`WAITING_PART` dan `due_at` lewat, urut hari terlambat.
19. `cost`: total hanya dari WO `CLOSED` dengan biaya. `tanpaBiaya` benar. Hasil berupa string desimal, tidak ada float. 20 aset teratas urut benar.
20. `repeat-failures`: ambang `minCount` dipatuhi. WO `PM` dan `CANCELLED` tidak dihitung.
21. `performance`: selesai, tepat waktu, tanpa pengerjaan ulang, dan median cocok. `n < 5` bertanda `lowSample`. Tidak ada skor gabungan di respons.
22. `stats`: `percentile`, `mean`, `rate` benar untuk daftar kosong, satu elemen, dan elemen genap.

**Konsistensi**
23. Dalam satu laporan, total sama dengan jumlah rinciannya.
24. Angka `wo-summary` sama dengan jumlah hasil list WO dengan filter yang sama (uji silang dengan modul).
25. Filter lantai, kategori, tipe mengikuti aset saat ini, dan `notes` menyebutkannya. WR tanpa aset keluar saat filter kategori dipakai.

**Keamanan dan keandalan**
26. Menulis di dalam `runReport` (mis. `UPDATE`) gagal karena transaksi read-only.
27. Kueri melebihi batas waktu → 503 `REPORT_TIMEOUT`. Himpunan > 50.000 baris → 422 `TOO_MANY_ROWS`.
28. Tidak ada tabel baru: `prisma/schema.prisma` tidak berubah (selain index yang disetujui) dan `migrate status` hanya memuat migrasi data izin.

**Export dan audit**
29. Export oleh Supervisor → file dan satu baris `REPORT_EXPORT` (key, filter, jumlah baris). Petugas → 403.
30. Audit gagal → tidak ada file. Lebih dari 50.000 baris → 422 tanpa file.
31. Sel berawalan `=`, `+`, `-`, `@` diberi awalan `'`. File diawali BOM.
32. Menjalankan `performance` dan `cost` menulis `REPORT_VIEW`. Laporan lain tidak.
33. Semua route `/api/reports/**` hanya menerima `GET` (method lain → 405).

---

## 10. Definition of Done

- [ ] Semua 33 tes hijau, ditambah `tsc --noEmit`, lint, dan `build`.
- [ ] Tabel izin bagian 3 terbukti lewat login nyata untuk kelima role.
- [ ] `grep -rnE "prisma\.(asset|workRequest|workOrder)\.|tx\.(asset|workRequest|workOrder)\." app lib --include=*.ts --include=*.tsx` hanya menemukan file di `lib/assets/`, `lib/work-requests/`, `lib/work-orders/`. Tidak ada di `lib/reports/` atau `app/`.
- [ ] `grep -rnE "queryRawUnsafe|executeRawUnsafe" app lib` kosong.
- [ ] `git diff prisma/schema.prisma` kosong (atau hanya index yang disetujui).
- [ ] Tidak ada paket baru di `package.json`.
- [ ] Tidak ada job terjadwal, `setInterval`, atau cache lintas user di kode laporan.
- [ ] Setiap laporan memiliki `definitions` dan `definitionVersion`.

---

## 11. Kontrak Agent

### Target State

Saat agent selesai, hal berikut harus ada dan terverifikasi:

- Kode `report:read`, `report:read-self`, `report:export` ada di DB untuk setiap role lewat migrasi data idempotent. `hasPermission` menghasilkan matriks bagian 3 persis, lewat sesi dan `ctx.permissions` yang nyata. Tidak ada fallback, wildcard, atau bypass.
- Laporan Fase 1–4 (11 key kecuali Inventory) berjalan, dengan definisi di bagian 4 dan bentuk respons di bagian 2.
- Semua query agregasi tinggal di `reports.ts` dalam folder modul asal dan memakai helper scope modul itu. `lib/reports/` tidak menyentuh tabel modul mana pun.
- Setiap laporan berjalan dalam transaksi `RepeatableRead`, `READ ONLY`, dengan `statement_timeout` 10 detik.
- Filter wajib (periode ≤ 366 hari, gedung atau `ALL`) ditegakkan. Hasil tidak pernah melampaui scope role.
- Export CSV hanya untuk `report:export`, ditulis ke audit sebelum file dikembalikan, dibatasi 50.000 baris, aman dari formula injection.
- Laporan `performance` dan `cost` tercatat saat dilihat. Petugas hanya bisa melihat kinerjanya sendiri.
- Halaman `/report` dengan katalog, filter, tabel, definisi metrik, dan status kosong yang jelas.
- Tidak ada tabel, view, atau paket baru. 33 tes bagian 9 lulus. `tsc --noEmit`, lint, dan `build` lulus (sesuaikan dengan `scripts` di `package.json`).

### Allowed Actions

- Langkah penemuan: membaca seluruh repo dan menjalankan query `SELECT` read-only ke database lokal untuk melihat tabel izin dan isinya.
- Membuat dan mengubah hanya file di daftar bagian 5, ditambah file test-nya.
- Membuat satu migrasi data izin `report:*` (SQL idempotent, disesuaikan dengan hasil penemuan).
- Menambahkan file `reports.ts` di `lib/assets/`, `lib/work-requests/`, `lib/work-orders/`. Tidak mengubah file lain di folder-folder itu.
- Membuat data uji (termasuk 50.000 WO sintetis) hanya di **database test**.
- Menjalankan `prisma validate`, `tsc --noEmit`, lint, test, dan `build`.
- Menjalankan `npm install` / `npm ci` untuk paket yang **sudah tercantum di `package.json`**. Tidak ada paket baru. Tambahkan `zod` dan test runner **hanya jika belum ada**.
- Mengusulkan index baru berdasarkan hasil `EXPLAIN`, dengan melaporkannya ke user. Index hanya dibuat setelah disetujui.
- Fase 5 hanya setelah skema Inventory ada, dan hanya dengan membaca skema itu lebih dulu.

### Forbidden Actions

- Menginstal paket apa pun, termasuk library chart, PDF, spreadsheet, antrean, dan cache.
- Membuat tabel, view, materialized view, trigger, atau fungsi database. Mengubah model Prisma. Mengedit migrasi lama, atau folder `generated/` secara manual.
- Menulis data dari kode laporan (`create`, `update`, `delete`, `upsert`, `executeRaw` selain dua pernyataan `SET` di `runner.ts`), kecuali baris audit lewat `lib/audit.ts`.
- Memakai `$queryRawUnsafe`, `$executeRawUnsafe`, atau menyusun SQL dari string yang berisi masukan pengguna.
- Menjalankan `prisma migrate reset`, `prisma db push`, `prisma migrate deploy`, atau perintah apa pun terhadap database selain lokal/test. Membuat data sintetis di database selain test.
- Menulis query agregasi untuk tabel modul lain di `lib/reports/` atau `app/`. Memanggil `prisma.<model>.*` modul lain di luar folder modulnya.
- Menyalin atau menulis ulang logika scope. Menerima `buildingIds`, `userId`, `scope`, atau peran dari klien. Menambahkan parameter "bypass", "skipScope", atau "asAdmin".
- Memberi Petugas akses ke laporan selain `performance` dirinya. Menambahkan izin untuk melihat kinerja petugas lain.
- Membuat skor gabungan, peringkat otomatis, atau papan peringkat petugas.
- Memakai `Number`, `parseFloat`, atau `Float` untuk uang. Mengembalikan uang sebagai angka JSON.
- Mengembalikan data tanpa batas: tanpa periode, periode > 366 hari, himpunan > 50.000 baris, atau tabel rincian tanpa batas jumlah.
- Menampilkan `0` atau `0%` untuk pembagi nol. Menyembunyikan WO tanpa biaya atau tanpa `started_at` tanpa menyebutnya di `notes`.
- Mengembalikan CSV sebelum audit ditulis, atau mengexport tanpa `report:export`.
- Membuat cache lintas user, hasil yang disimpan, job terjadwal, `setInterval`, atau proses latar belakang.
- Memperluas fallback `asset.*` ke `report:*`, menambah wildcard (`report:*`), atau menambah bypass role. Menghapus atau mengubah baris izin yang sudah ada.
- Menghapus sesi aktif atau mengubah cara `ctx.permissions` dibangun tanpa persetujuan user. Cukup dokumentasikan langkah deploy.
- Mengganti `hasPermission` dengan pengecekan `auth.role === ...`.
- Mengerjakan modul lain (PM, Inventory selain Fase 5, Master Data) di PR ini. Membuat tampilan audit baru.
- Memakai `any`, `@ts-ignore`, `@ts-expect-error`, atau mematikan aturan lint untuk meloloskan build atau test.
- Melonggarkan, menghapus, atau melewati test agar lulus (termasuk uji scope dan matriks izin).
- Membaca, mencetak, atau menyalin isi `.env` ke output, log, atau commit.
- Melakukan `git push`, commit langsung ke `main`, atau `--no-verify`.
- Mengakses jaringan di luar yang dibutuhkan `npm install`.

---

## 12. Yang sengaja dilewati

- Tren aset historis dan laporan "aset pada tanggal X" (tidak ada riwayat status aset).
- Laporan terjadwal lewat email, dasbor KPI, dan notifikasi ambang.
- Export PDF dan XLSX. Pengguna bisa memakai cetak peramban atau membuka CSV di Excel.
- Pemisahan waktu menunggu part dari MTTR (perlu mengolah `wo_status_logs`).
- Biaya suku cadang dan tenaga kerja (menunggu Inventory dan data biaya yang lebih rinci).
- Pembatasan laju (rate limit) pada laporan, dan antrean laporan panjang.
- Scope per `equipment_family`.

## 13. Risiko

- **Kualitas data menentukan makna laporan.** Petugas yang lupa menekan "mulai" membuat `started_at` kosong. `actual_cost` diisi manual dan sering kosong. Karena itu semua laporan menampilkan jumlah data yang dikecualikan.
- **PM compliance hanya mengukur WO yang sudah dibuat.** Jadwal PM yang tidak menghasilkan WO (generator mati, aset `OUT_OF_SERVICE` ditahan) tidak terhitung dan membuat kepatuhan tampak lebih baik dari kenyataan. Pasangkan dengan daftar PM terlambat milik modul Maintenance.
- **`Maintenance.md` belum ada.** Laporan PM bergantung pada kolom `type`, `due_at`, `done_at` di tabel WO, bukan pada tabel jadwal, jadi rencana ini tetap bisa dikerjakan. Tetapi kalau rencana PM nanti mengubah arti `due_at` atau cara WO PM dibuat, definisi bagian 4 perlu dicek ulang.
- **`done_at` berubah saat WO dikerjakan ulang**, sehingga MTTR memakai penyelesaian terakhir. Pengerjaan ulang juga tidak terpisah dari waktu tunggu part.
- **Atribusi kinerja memakai petugas terakhir.** WO yang berpindah tangan mengkreditkan petugas terakhir. Metrik kinerja perorangan peka secara organisasi. Pertimbangkan kebijakan penggunaannya sebelum dibuka ke Supervisor dan BM.
- **Filter lantai, kategori, tipe memakai lokasi aset saat ini.** Aset yang pernah dipindah lantai akan "menarik" WO lamanya ke lantai barunya.
- **"Tim" = gedung.** Jika nanti Tim mencakup `equipment_family`, setiap helper scope modul harus diperbarui, dan laporan ikut otomatis karena memakai helper yang sama.
- **Fase 5 bergantung pada skema Inventory yang belum ada.** Nama tabel dan kolom di SCOPE hanya usulan.
- **Pengguna perlu login ulang** setelah migrasi izin bila `ctx.permissions` dibuat saat login. Tanpa itu, semua role mendapat 403.
- **Rencana lain mengasumsikan izin di kode**, sedangkan repo memakai izin dari DB. Rencana Asset, WR, Master Data, dan User Management perlu diselaraskan sebelum dikerjakan agen.
- **Laporan berat pada periode lebar.** Dibatasi 366 hari, 50.000 baris, dan timeout 10 detik. Kalau batas ini terlalu ketat untuk Admin, naikkan di satu konstanta, jangan hilangkan.
