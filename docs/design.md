# Design System & Product Specification --- Asset Management (/assets)

**Versi:** 2.0 · **Status:** Proposed baseline, siap handoff dengan keputusan bisnis terbuka

**Normatif:** WAJIB = acceptance criterion; SEBAIKNYA = default yang dapat diubah dengan review; OPSIONAL = di luar kebutuhan minimum. Dokumen ini berlaku untuk modul Assets; token dan pola shell dapat digunakan ulang oleh modul lain, tetapi bukan spesifikasi lengkap modul lain.

> Sumber kebenaran desain untuk modul Asset Management pada dashboard SaaS profesional. Dokumen ini menjadi acuan product, design, dan engineering sebelum implementasi.

------------------------------------------------------------------------

## 1. Product Overview

### Tujuan Dashboard

Menyediakan satu tempat untuk mengelola siklus hidup aset: menemukan aset dengan cepat, melihat detail teknis, menambah atau mengubah data, mengimpor massal, mencetak QR, dan mengubah status sesuai kewenangan.

### User Persona

  -------------------------------------------------------------------------------------------------
  Persona                 Kebutuhan utama                                   Frekuensi
  ----------------------- ------------------------------------------------- -----------------------
  Admin                   CRUD penuh, import, export, koreksi data          Harian

  Chief                   Approval RETIRED, audit data, export              Harian

  Building Manager        Melihat aset di gedungnya, export                 Harian

  Supervisor              Menambah/ubah aset tim, menandai OUT_OF_SERVICE   Harian

  Petugas                 Melihat aset dalam WO miliknya, scan QR           Harian
  -------------------------------------------------------------------------------------------------

### Jobs-to-be-Done

-   Saat menerima laporan kerusakan, saya ingin menemukan aset lewat `asset_code` atau `no_asset` dalam hitungan detik.
-   Saat ada aset baru, saya ingin menambahkannya tanpa salah memilih lantai atau ruang.
-   Saat melakukan audit, saya ingin memfilter aset berdasarkan gedung, lantai, ruang, kategori, tipe, dan status.
-   Saat aset tidak lagi dipakai, saya ingin mengubah statusnya menjadi RETIRED tanpa menghapus data historis.
-   Saat petugas datang, saya ingin mencetak QR agar aset bisa dipindai langsung.

### Metrik Keberhasilan Desain

-   Waktu menemukan aset lewat pencarian \< 10 detik.
-   Import massal berhasil \> 95% pada percobaan pertama.
-   Nol data invalid akibat lantai/ruang tidak sesuai gedung.
-   Semua perubahan status memiliki jejak audit yang terlihat oleh role berwenang.
-   Tidak ada aksi hard delete di UI.

------------------------------------------------------------------------

## 2. Design Principles

  -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Prinsip                             Implikasi praktis
  ----------------------------------- -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Hierarki dalam 3 detik              Nama aset, status, lokasi, dan `asset_code` selalu terlihat sebelum detail teknis.

  Minimalis tetapi padat              Gunakan border tipis, whitespace konsisten, dan satu warna aksen. Tidak ada gradient dekoratif.

  Satu sistem token                   Warna, spacing, radius, tipografi, dan state memakai token yang sama di semua komponen.

  Scanable                            Angka, status, dan lokasi memakai format konsisten; status memakai badge dengan teks, bukan warna saja.

  Aman secara operasional             Aturan scope dan permission terlihat dari UI: aksi yang tidak berhak diakses disembunyikan; aksi yang diizinkan tetapi sementara tidak tersedia diberi alasan yang dapat diakses.
  -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

------------------------------------------------------------------------

## 3. Information Architecture

  -------------------------------------------------------------------------------------------------------------------------------------
  Level             Halaman                  Tujuan                      Komponen utama
  ----------------- ------------------------ --------------------------- --------------------------------------------------------------
  1                 `/assets`                Daftar dan pencarian aset   Page header, KPI ringkas, filter bar, data table, pagination

  2                 `/assets/new`            Menambah aset               Form aset, cascading location, validasi

  2                 `/assets/:id`            Detail aset                 Header aset, status badge, tab detail, riwayat, QR

  2                 `/assets/:id/edit`       Mengubah aset               Form edit, field readonly

  2                 `/assets/import`         Import massal               Upload, mapping, preview, result

  2                 `/assets/:id/print-qr`   Cetak QR                    Print layout, QR preview

  3                 `/assets/:id/history`    Riwayat PM dan WO           Timeline, tabel riwayat
  -------------------------------------------------------------------------------------------------------------------------------------

### Prioritas Konten di Halaman List

1.  Pencarian `asset_code` dan `no_asset`.
2.  Filter lokasi dan status.
3.  Tabel aset.
4.  Aksi massal: export dan cetak QR.
5.  KPI ringkas sebagai konteks, bukan pusat perhatian.

------------------------------------------------------------------------

## 4. Layout & Grid

### App Shell

-   Sidebar: 240px, collapsible menjadi 72px.
-   Topbar: 64px, berisi breadcrumb, search global, notifikasi, profil.
-   Content area: padding 32px desktop, 24px tablet, 16px mobile.
-   Max-width konten: 1440px di dalam area setelah sidebar; tabel dapat memakai seluruh area tersedia.
-   Grid: 12 kolom, gutter 24px.

### Breakpoint

  -------------------------------------------------------------------------------------------------------------
  Nama                    Lebar                   Perilaku
  ----------------------- ----------------------- -------------------------------------------------------------
  Mobile                  \< 640px                Sidebar drawer, filter collapsible, tabel menjadi card list

  Tablet                  640--1023px             Sidebar collapsed, filter 2 kolom, tabel horizontal scroll

  Desktop                 1024--1439px            Layout penuh, sidebar 240px

  Wide                    ≥ 1440px                Konten max 1440px, tetap center
  -------------------------------------------------------------------------------------------------------------

### Density

-   Default: comfortable, row height 56px.
-   Compact: row height 44px, tersedia untuk pengguna dengan layar besar.
-   Pilihan density disimpan per pengguna.

------------------------------------------------------------------------

## 5. Color System

### Light Mode

  Token                HEX         Penggunaan              Rasio sumber (belum diverifikasi)
  -------------------- ----------- ----------------------- -----------------------------------
  `--bg-canvas`        `#F8FAFC`   Latar halaman           ---
  `--bg-surface`       `#FFFFFF`   Card, tabel, modal      ---
  `--border-subtle`    `#E2E8F0`   Border tabel dan card   ---
  `--text-primary`     `#0F172A`   Judul dan angka utama   17.85:1
  `--text-secondary`   `#475569`   Label dan metadata      7.58:1
  `--text-muted`       `#64748B`   Placeholder, caption    4.76:1
  `--accent`           `#2563EB`   CTA, link, focus ring   5.17:1
  `--success`          `#15803D`   Status ACTIVE           4.54:1
  `--warning`          `#B45309`   Status OUT_OF_SERVICE   5.02:1
  `--danger`           `#B91C1C`   Error, aksi berisiko    5.94:1
  `--neutral-status`   `#475569`   Status netral           7.58:1

### Dark Mode

  Token                HEX         Penggunaan
  -------------------- ----------- -------------------------
  `--bg-canvas`        `#0B1220`   Latar halaman
  `--bg-surface`       `#111827`   Card dan tabel
  `--border-subtle`    `#1F2937`   Border
  `--text-primary`     `#F8FAFC`   Teks utama
  `--text-secondary`   `#CBD5E1`   Teks sekunder
  `--text-muted`       `#94A3B8`   Caption
  `--accent`           `#60A5FA`   CTA dan link
  `--success`          `#4ADE80`   ACTIVE
  `--warning`          `#FBBF24`   OUT_OF_SERVICE
  `--danger`           `#F87171`   Error dan aksi berisiko

### Aturan Warna

-   Warna status harus selalu disertai teks dan ikon.
-   Merah untuk error dan aksi berisiko; RETIRED menggunakan netral karena merupakan status siklus hidup, bukan error.
-   Accent digunakan untuk aksi utama, link, fokus, dan pilihan aktif; tidak ada kuota luas warna yang arbitrer.
-   Tidak ada gradient pada background utama.

------------------------------------------------------------------------

## 6. Typography

-   Font utama: `Inter`, fallback `system-ui, -apple-system, sans-serif`.
-   Font kode: `JetBrains Mono`, fallback `monospace`, untuk `asset_code`, `no_asset`, dan `serial_number`.

  Style     Ukuran   Line-height   Weight   Penggunaan
  --------- -------- ------------- -------- --------------------------
  Display   32px     40px          600      Judul halaman
  H1        24px     32px          600      Judul section
  H2        20px     28px          600      Judul card
  Body      14px     20px          400      Teks umum
  Label     13px     18px          500      Label form dan tabel
  Caption   12px     16px          400      Metadata dan helper text
  Metric    28px     36px          600      Angka KPI

------------------------------------------------------------------------

## 7. Spacing, Radius, Border, Elevation

### Spacing Scale

`4, 8, 12, 16, 24, 32, 40, 48, 64`

### Token

  ----------------------------------------------------------------------------------
  Token                   Nilai                              Penggunaan
  ----------------------- ---------------------------------- -----------------------
  `--space-1`             4px                                Gap ikon dan teks

  `--space-2`             8px                                Padding badge

  `--space-3`             12px                               Gap form

  `--space-4`             16px                               Padding card kecil

  `--space-6`             24px                               Padding card utama

  `--space-8`             32px                               Jarak antar-section

  `--radius-sm`           6px                                Input dan badge

  `--radius-md`           10px                               Card dan modal

  `--radius-lg`           14px                               Panel besar

  `--shadow-sm`           `0 1px 2px rgba(15,23,42,0.06)`    Elemen sticky

  `--shadow-md`           `0 8px 24px rgba(15,23,42,0.10)`   Dropdown dan modal
  ----------------------------------------------------------------------------------

### Aturan

-   Gunakan border 1px sebelum shadow.
-   Card biasa tanpa shadow; shadow-sm opsional untuk elemen sticky, shadow-md untuk overlay.
-   Radius tidak boleh campur dalam satu komponen.

------------------------------------------------------------------------

## 8. Component Inventory

### 8.1 App Shell

-   Sidebar berisi menu utama dengan item aktif memakai background `--accent` 8%.
-   Topbar berisi breadcrumb `Assets / Detail`.
-   Page header berisi judul, deskripsi singkat, dan aksi utama.
-   Aksi utama: `Tambah Aset`.
-   Aksi sekunder: `Import`, `Export`, `Cetak QR`.

### 8.2 KPI Ringkas

Empat card: Total Aset, ACTIVE, OUT_OF_SERVICE, RETIRED. - Angka besar, label kecil, delta opsional. - Klik card menerapkan filter status; Total Aset menghapus filter status. KPI mengikuti scope dan filter selain status.

### 8.3 Filter Bar

-   Search input dengan placeholder `Cari asset_code atau no_asset`.
-   Filter: Gedung, Lantai, Ruang, Kategori, Tipe, Status.
-   Filter lokasi bersifat cascading: Gedung → Lantai → Ruang.
-   Tombol `Reset` dan `Terapkan`.
-   Filter aktif tampil sebagai chip yang bisa dihapus.

### 8.4 Data Table Aset

Kolom wajib:

  ---------------------------------------------------------------------------------------------------------------------------------------------
  Kolom                               Aturan
  ----------------------------------- ---------------------------------------------------------------------------------------------------------
  Checkbox                            Untuk aksi massal

  Asset Code                          Monospace, link ke detail

  No. Asset                           Monospace

  Nama Aset                           Maksimal 2 baris; nama lengkap tersedia melalui detail dan disclosure yang dapat diakses keyboard/touch

  Kategori                            Teks

  Tipe                                Teks

  Lokasi                              Format `Gedung · Lantai · Ruang`

  Status                              Badge

  Aksi                                Dropdown: Lihat, Ubah, Cetak QR, Ubah Status
  ---------------------------------------------------------------------------------------------------------------------------------------------

State tabel: - Default, hover row, selected row. - Loading: skeleton 8 baris. - Empty: pesan dan CTA `Tambah Aset` hanya jika diizinkan. - Error: pesan retry. - No result: `Tidak ada aset yang cocok. Coba ubah filter.`

### 8.5 Detail Aset

Header: - Nama aset, `asset_code`, status badge. - Aksi: `Ubah`, `Cetak QR`, `Ubah Status`. - Jika RETIRED: aksi edit yang relevan disabled dengan alasan terlihat `Aset RETIRED bersifat read-only.`

Tab: - Detail: info umum, lokasi, detail teknis. - Riwayat PM: tampil setelah modul PM tersedia. - Riwayat WO: tampil setelah modul WO tersedia.

Detail teknis: - Manufacturer, model, serial_number, installation_date. - `serial_number` memakai font monospace. - Tanggal format `DD MMM YYYY`.

### 8.6 Form Tambah/Edit Aset

Field: - `asset_code` --- wajib, unik, readonly saat edit. - `no_asset` --- wajib. - Nama aset, kategori, tipe. - Gedung, lantai, ruang --- cascading dan wajib valid. - Manufacturer, model, serial_number, installation_date. - Status awal: ACTIVE.

Validasi: - Lantai harus milik gedung yang dipilih. - Ruang harus milik lantai yang dipilih. - `asset_code` tidak bisa diubah setelah dibuat. - Error tampil inline di bawah field. - Tombol simpan disabled saat proses.

### 8.7 Import Massal

Langkah: 1. Upload file. 2. Validasi format. 3. Preview dan mapping. 4. Import. 5. Ringkasan hasil.

State: - File kosong, format salah, baris invalid, partial success, success. - Tampilkan jumlah berhasil, gagal, dan alasan gagal. - Unduh template dan unduh error report.

### 8.8 Export dan Cetak QR

-   Export mengikuti filter aktif.
-   Format: CSV dan XLSX.
-   Cetak QR mendukung satu aset atau hasil pilihan massal.
-   Layout cetak: QR, nama aset, `asset_code`, lokasi.

### 8.9 Badge Status

  Status           Warna     Teks
  ---------------- --------- ----------------
  ACTIVE           Success   ACTIVE
  OUT_OF_SERVICE   Warning   OUT_OF_SERVICE
  RETIRED          Neutral   RETIRED

### 8.10 Modal Ubah Status

-   Menampilkan status saat ini dan status tujuan.
-   Alasan perubahan wajib untuk OUT_OF_SERVICE dan RETIRED.
-   Untuk RETIRED: tampil approval Chief.
-   Konfirmasi memakai kata kerja eksplisit: `Ubah ke OUT_OF_SERVICE`, bukan `OK`.

### 8.11 Komponen Lain

-   Button: primary, secondary, ghost, danger.
-   Input, select, checkbox, radio, toggle.
-   Tooltip, dropdown, modal, drawer, toast.
-   Tabs, pagination, skeleton, error state.
-   State diterapkan sesuai fungsi komponen; empty/error untuk kontainer data, loading untuk aksi asinkron, focus untuk kontrol interaktif.

------------------------------------------------------------------------

## 9. Data Visualization

### Chart yang Diizinkan

-   Bar chart: jumlah aset per gedung atau kategori.
-   Donut chart: komposisi status, maksimal 3 slice utama.
-   Line chart: tren penambahan aset per bulan.

### Aturan

-   Warna seri maksimal 6.
-   Legend selalu terlihat.
-   Tooltip menampilkan nilai dan satuan.
-   Locale default id-ID: ribuan titik, desimal koma; kode aset tidak diformat sebagai angka.
-   Persentase maksimal 1 desimal.
-   Tanggal memakai format `DD MMM YYYY`.
-   Larangan: chart 3D, dual axis tanpa alasan kuat, warna pelangi tanpa makna.

------------------------------------------------------------------------

## 10. Interaction & Motion

  Interaksi    Durasi   Easing
  ------------ -------- ----------
  Hover        120ms    ease-out
  Focus ring   120ms    ease-out
  Dropdown     160ms    ease-out
  Modal        200ms    ease-out
  Toast        200ms    ease-out

-   Motion hanya untuk menjelaskan perubahan.
-   Loading table memakai skeleton, bukan spinner penuh layar.
-   Perubahan status memakai toast sukses dan update badge tanpa reload.
-   Hormati `prefers-reduced-motion`.

------------------------------------------------------------------------

## 11. Accessibility

-   Kontras teks minimal 4.5:1; teks besar minimal 3:1.
-   Focus visible dengan ring 2px `--accent`.
-   Semua aksi bisa diakses keyboard.
-   Tabel memiliki caption dan header yang jelas.
-   Status tidak hanya dibedakan lewat warna.
-   Modal memakai focus trap dan `Esc` untuk menutup.
-   QR memiliki alternatif teks berupa asset_code dan tujuan pemindaian.
-   Error form terhubung ke field via `aria-describedby`.
-   Checklist WCAG 2.2 AA wajib lulus sebelum handoff.

------------------------------------------------------------------------

## 12. Responsive Behavior

  --------------------------------------------------------------------------------------------
  Breakpoint     Sidebar        Tabel                Filter              Chart
  -------------- -------------- -------------------- ------------------- ---------------------
  Mobile         Drawer         Card list per aset   Bottom sheet        Full width, stacked

  Tablet         Collapsed      Horizontal scroll    2 kolom             2 kolom

  Desktop        Expanded       Full table           Wrap sesuai ruang   2 kolom

  Wide           Expanded       Full table           Wrap sesuai ruang   3 kolom
  --------------------------------------------------------------------------------------------

-   Di mobile, aksi massal dipindahkan ke menu `More`.
-   Kolom teknis disembunyikan di card list dan tetap tersedia di detail.
-   Tombol cetak QR tetap terlihat di detail.

------------------------------------------------------------------------

## 13. Content & Microcopy

Nada bahasa: ringkas, profesional, tidak ambigu.

  ---------------------------------------------------------------------------------------------------------------------
  Konteks                             Copy
  ----------------------------------- ---------------------------------------------------------------------------------
  Empty state                         `Belum ada aset. Tambahkan aset pertama untuk mulai mengelola inventaris.`

  No result                           `Tidak ada aset yang cocok. Coba ubah kata kunci atau filter.`

  Error validasi lokasi               `Lantai yang dipilih tidak termasuk dalam gedung ini.`

  Error ruang                         `Ruang yang dipilih tidak termasuk dalam lantai ini.`

  Asset code readonly                 `Asset code tidak dapat diubah setelah aset dibuat.`

  Retired read-only                   `Aset RETIRED bersifat read-only dan tidak dapat dipilih pada WR atau WO baru.`

  Konfirmasi RETIRED                  `Ajukan RETIRED? Aset akan menjadi read-only setelah disetujui Chief.`

  Sukses import                       `Import selesai. 120 aset berhasil, 3 gagal.`

  Sukses status                       `Status aset berhasil diubah menjadi OUT_OF_SERVICE.`
  ---------------------------------------------------------------------------------------------------------------------

------------------------------------------------------------------------

## 14. Semantic tokens dan kontrak komponen

Token pada bagian 5--7 adalah definisi dasar; tabel berikut menambah peran semantik, bukan kode CSS. Jangan memakai warna literal pada komponen.

  ------------------------------------------------------------------------------------------------
  Token semantik           Light               Dark                Fungsi
  ------------------------ ------------------- ------------------- -------------------------------
  action-primary-bg        #2563EB             #60A5FA             CTA

  action-primary-fg        #FFFFFF             #0B1220             Teks CTA

  action-primary-hover     #1D4ED8             #93C5FD             Hover CTA

  action-primary-pressed   #1E40AF             #3B82F6             Pressed

  border-control           #64748B             #94A3B8             Batas kontrol yang diperlukan

  surface-hover            #F1F5F9             #1E293B             Hover row

  surface-selected         #EFF6FF             #172554             Pilihan aktif

  focus-ring               #2563EB             #93C5FD             Fokus

  status-active-bg / fg    #DCFCE7 / #166534   #052E16 / #86EFAC   ACTIVE

  status-oos-bg / fg       #FEF3C7 / #92400E   #451A03 / #FDE68A   OUT_OF_SERVICE

  status-retired-bg / fg   #F1F5F9 / #475569   #1E293B / #CBD5E1   RETIRED

  status-error-bg / fg     #FEE2E2 / #991B1B   #450A0A / #FCA5A5   Error

  overlay                  Hitam 48%           Hitam 64%           Backdrop
  ------------------------------------------------------------------------------------------------

Kontras wajib diuji pada pasangan foreground/background aktual, termasuk hover, focus, badge, dan dark mode. Nilai rasio dari baseline bukan bukti kelulusan.

### Anatomy dan ukuran

  ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Komponen                Anatomy / ukuran                                                       Perilaku
  ----------------------- ---------------------------------------------------------------------- ----------------------------------------------------------------------------------
  Button                  Ikon opsional 16px, label, gap 8px; tinggi 40px desktop, 44px mobile   Primary satu per konteks; loading mempertahankan lebar dan mencegah submit ulang

  Icon button             Target 40px desktop, 44px mobile                                       Nama aksesibel; tooltip bukan satu-satunya label

  Input/select            Label, control 40/44px, helper/error; padding horizontal 12px          Label tetap terlihat, placeholder bukan label

  Badge                   Tinggi minimum 24px, gap 4px, teks 12px                                Tidak interaktif kecuali dirancang sebagai filter

  Card                    Padding 16/24px, radius 10px                                           Border tipis; tidak semua section harus dibungkus card

  Table                   Header 44px; row minimum 56px atau 44px compact                        Tinggi boleh bertambah untuk teks panjang

  Dialog                  Lebar 480px default, 640px untuk konten kompleks                       Header, body scroll, footer; mobile hampir penuh lebar

  Drawer                  Lebar 480px desktop, penuh mobile                                      Filter mobile dapat berupa bottom sheet

  Toast                   Maksimum 360px, tidak menutupi fokus                                   Sukses sementara; error penting tetap terlihat di konteks

  Pagination              Previous, next, halaman, jumlah hasil, page size                       Label aksesibel dan status halaman
  ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

Ikon menggunakan satu keluarga outline, stroke konsisten, 16px inline dan 20px navigasi. Jangan gunakan emoji sebagai ikon sistem. Z-order: sticky 20, dropdown 40, backdrop 45, dialog 50, toast 60; dropdown dalam dialog harus berada di atas dialog terkait.

## 15. Screen blueprints dan interaction contract

### 15.1 List --- /assets

Urutan vertikal: breadcrumb → judul/deskripsi dan Tambah Aset → KPI ringkas → toolbar pencarian/filter → chip filter aktif → tabel → pagination. Import/Export ditempatkan sebagai aksi sekunder; Cetak QR massal muncul setelah pilihan. Hindari chart di jalur kerja utama.

-   Desktop: search minimum 240px; filter utama Gedung dan Status terlihat; filter lain boleh masuk panel Filter lainnya dengan jumlah aktif. Jangan memaksa enam select dalam satu baris.
-   Mobile: judul dan CTA wrap, KPI grid dua kolom, search penuh, tombol Filter membuka sheet; card memuat checkbox, nama, kode, lokasi, status, menu aksi.
-   Search mencakup asset_code/no_asset; rekomendasi tambahan nama aset. Trim spasi, pencocokan tidak peka huruf besar/kecil jika backend mendukung; debounce 300ms, Enter langsung.
-   Filter memakai draft sampai Terapkan; Reset mengembalikan default. Search, KPI dan penghapusan chip langsung berlaku. Perubahan filter mengembalikan halaman ke 1.
-   Gedung berubah → lantai dan ruang direset; lantai berubah → ruang direset. Jangan tampilkan opsi di luar scope.
-   URL menyimpan search, filter, sort, page dan page size; back navigation memulihkan state. Density merupakan preferensi pengguna.
-   Default page size 25; pilihan 10/25/50/100. Default sort asset_code ascending dengan tie-breaker stabil. Sort hanya kolom yang didukung server; tampilkan arah sort.
-   Header checkbox memilih halaman saat ini. Tampilkan jumlah pilihan; jangan menyiratkan seluruh hasil terpilih. Pilihan dibersihkan ketika filter, sort atau halaman berubah, dengan pemberitahuan jika sebelumnya ada pilihan.
-   Export seluruh hasil filter dibedakan dari Export pilihan. QR massal hanya untuk pilihan eksplisit. Jumlah dan scope ditampilkan sebelum aksi.
-   Tabel scroll horizontal hanya di kontainer; kolom identitas tetap mudah ditemukan. Jangan gunakan klik seluruh row sebagai satu-satunya navigasi.
-   Loading awal skeleton; refetch mempertahankan data lama dengan indikator. Respons lama tidak boleh menimpa hasil query terbaru.
-   Error refetch mempertahankan data terakhir dengan label gagal memperbarui dan Retry. Empty dataset berbeda dari no-result dan forbidden.

### 15.2 Detail --- /assets/:id

Header: breadcrumb, nama, kode, status, aksi Ubah/Cetak QR/Ubah Status. Ringkasan lokasi dan no_asset tepat di bawah header. Desktop: informasi umum dan teknis dua kolom; mobile satu kolom. Tab Detail, Riwayat PM, Riwayat WO, Audit status (tambahan rekomendasi). Tab modul yang belum tersedia tidak ditampilkan; jangan tampilkan data palsu.

-   Nilai kosong: "---" dengan konteks belum diisi bila perlu; bukan angka nol.
-   Riwayat menampilkan tanggal, jenis, referensi, pelaku (sesuai permission), status, alasan; urutan terbaru dahulu.
-   RETIRED tetap dapat dilihat, diekspor dan dicetak QR jika diizinkan; tidak dapat diedit atau dipilih pada WR/WO baru.
-   Detail tidak ditemukan: pesan dan kembali ke daftar; akses ditolak tidak mengungkap data aset.

### 15.3 Tambah/Edit

Form dibagi Informasi aset → Lokasi → Detail teknis. Desktop maksimum 960px, grid dua kolom; mobile satu kolom. Footer Simpan dan Batal, sticky hanya jika tidak menutup konten/fokus.

  -------------------------------------------------------------------------------------------------------------------
  Field                                Kontrak
  ------------------------------------ ------------------------------------------------------------------------------
  asset_code                           Wajib, unik; readonly edit, dapat disalin

  no_asset                             Wajib; aturan unik belum ditetapkan

  Nama, kategori, tipe                 Rekomendasi wajib; konfirmasi aturan bisnis

  Gedung, lantai, ruang                Wajib, relasi valid; child disabled sampai parent tersedia

  Manufacturer, model, serial_number   Opsional sebagai default usulan

  installation_date                    Date picker dan input keyboard; aturan tanggal bisnis belum ditetapkan

  Status                               ACTIVE pada create; perubahan melalui workflow status, bukan field edit umum
  -------------------------------------------------------------------------------------------------------------------

Validasi saat blur dan submit; setelah error, validasi ulang saat dikoreksi. Submit invalid memfokuskan error pertama dan menampilkan ringkasan bila banyak. Server menjadi otoritas uniqueness, permission dan relasi. Simpan gagal tidak menghapus input. Navigasi dengan perubahan belum disimpan meminta konfirmasi. Konflik update menampilkan pilihan memuat versi terbaru; jangan menimpa diam-diam.

### 15.4 Import --- /assets/import

Stepper halaman penuh: Upload → Mapping & validasi → Review → Proses → Hasil. Tidak ada modal bertumpuk. - Template memuat nama kolom, contoh, dan aturan wajib; file type, batas ukuran/baris mengikuti kontrak backend dan ditampilkan sebelum upload. - Mapping menunjukkan kolom sumber/tujuan; kolom wajib yang belum dipetakan menghalangi lanjut. - Preview menampilkan nomor baris sumber, data, error field, duplikat, jumlah valid/invalid. - Default usulan create-only; duplikat tidak di-overwrite. Partial import hanya setelah pengguna menyetujui jumlah valid dan invalid. - Proses menampilkan progres jika tersedia; jika tidak, indikator indeterminate. Cegah pengiriman ganda; jangan menjanjikan pembatalan setelah commit. - Hasil: total, berhasil, gagal, dilewati (jika relevan), unduh error report, kembali ke daftar. Retry hanya baris gagal; server mencegah duplikasi. - Jangan menampilkan data lintas scope pada pesan validasi duplikat.

### 15.5 Export dan QR

Export memakai filter/scope yang dinyatakan saat aksi; bukan hanya halaman yang sedang terlihat. Format CSV/XLSX, status preparing/ready/failed, Retry; file kosong tidak dianggap sukses tanpa penjelasan. File export mengikuti permission dan mencegah formula spreadsheet dari nilai teks tak tepercaya.

QR preview menampilkan ukuran label, jumlah label, nama, asset_code, lokasi dan area QR. Default usulan label 50 × 30 mm, QR minimal 20 mm dengan quiet zone empat modul; ukuran final wajib diuji pada printer dan jarak scan aktual. Print menggunakan hitam di atas putih, tanpa shell, tombol, atau badge dekoratif. Sediakan print ulang dan alternatif kode teks. QR tidak memberikan bypass autentikasi; payload masih keputusan terbuka.

## 16. Permission, status lifecycle dan audit

Matriks berikut adalah rancangan konservatif dari persona sumber, bukan konfirmasi kebijakan backend.

  ----------------------------------------------------------------------------------------------------------------
  Aksi                     Admin        Chief                  Building Manager   Supervisor         Petugas
  ------------------------ ------------ ---------------------- ------------------ ------------------ -------------
  Lihat aset               Scope izin   Scope izin             Gedung sendiri     Scope tim          WO miliknya

  Tambah/edit              Ya           Belum ditetapkan       Tidak              Scope tim          Tidak

  Import                   Ya           Tidak secara default   Tidak              Tidak              Tidak

  Export                   Ya           Ya                     Gedung sendiri     Belum ditetapkan   Tidak

  Ajukan RETIRED           Usulan ya    Usulan ya              Tidak              Belum ditetapkan   Tidak

  Approve/reject RETIRED   Tidak        Ya                     Tidak              Tidak              Tidak

  OUT_OF_SERVICE           Usulan ya    Belum ditetapkan       Tidak              Scope tim          Tidak

  Cetak QR                 Usulan ya    Belum ditetapkan       Belum ditetapkan   Belum ditetapkan   Scan saja
  ----------------------------------------------------------------------------------------------------------------

Belum ditetapkan berarti tidak diaktifkan sebelum kebijakan disetujui. Semua aksi tetap diperiksa server; UI bukan boundary keamanan. Scope berlaku pada list, detail, KPI, search, import, export, QR, dan audit. Tidak ada hard delete.

### State machine usulan

  ------------------------------------------------------------------------------------------------
  Dari                      Aksi                    Hasil
  ------------------------- ----------------------- ----------------------------------------------
  ACTIVE                    Tandai OUT_OF_SERVICE   OUT_OF_SERVICE, alasan wajib

  OUT_OF_SERVICE            Pulihkan                ACTIVE, hanya jika kebijakan menyetujui

  ACTIVE / OUT_OF_SERVICE   Ajukan RETIRED          Status aset tetap; approval Pending terpisah

  Pending                   Chief menyetujui        RETIRED, read-only

  Pending                   Chief menolak           Status aset tetap; alasan penolakan

  RETIRED                   Edit / reaktivasi       Tidak tersedia
  ------------------------------------------------------------------------------------------------

Pending bukan status aset keempat. Tampilkan label approval terpisah, cegah pengajuan ganda. Usulan separation of duties: pemohon tidak menyetujui permohonannya sendiri; perlu keputusan bila Chief adalah satu-satunya approver. Status hanya berubah setelah respons server sukses. Konflik atau permission berubah: refresh data dan tampilkan alasan. Audit menyimpan status lama/baru, waktu, aktor, alasan, referensi approval; tidak dapat diedit melalui UI.

## 17. Accessibility dan responsive acceptance

-   Target WCAG 2.2 AA; target sentuh 44 × 44px sebagai default produk, minimum WCAG 24 × 24px atau pengecualian yang sah.
-   Kontras teks normal 4.5:1, besar 3:1; batas kontrol dan indikator penting 3:1 terhadap warna bersebelahan. Border dekoratif tidak wajib memenuhi rasio kontrol.
-   Focus ring 2px dengan offset 2px; tidak tertutup sticky header/footer. Fokus kembali ke pemicu setelah dialog ditutup.
-   Tab order mengikuti urutan visual; skip link menuju konten utama. Menu dan dialog dapat dioperasikan tanpa mouse.
-   Dialog memiliki nama, deskripsi, focus trap; Escape menutup bila aman. Jangan menutup proses aktif tanpa menjelaskan konsekuensi.
-   Status loading/success diumumkan secara nonintrusif; error kritis diumumkan dan tetap tersedia. Jangan mengandalkan toast untuk error field.
-   Gunakan tabel semantik, header sort yang mengumumkan arah, label checkbox unik, dan alternatif tabel/ringkasan untuk chart.
-   Uji reflow pada 320 CSS px, zoom 200% dan 400%, text spacing, keyboard, screen reader, reduced motion, light/dark. Tabel dua dimensi boleh scroll dalam kontainer.
-   Mobile filter sheet memiliki Terapkan/Reset yang terlihat dan tidak menutupi fokus. Tidak ada overflow halaman.

## 18. Design QA dan acceptance criteria

  -----------------------------------------------------------------------------------------------------------------------------
  ID                      Skenario                   Lulus bila
  ----------------------- -------------------------- --------------------------------------------------------------------------
  A01                     Cari kode aset             Hasil sesuai scope; no-result jelas; URL dan back memulihkan state

  A02                     Ganti gedung               Lantai/ruang lama direset; relasi invalid ditolak server

  A03                     Edit kode                  asset_code readonly; perubahan tidak diterima

  A04                     Role tanpa akses           Data tidak bocor dari detail, KPI, search, export atau QR

  A05                     Ajukan RETIRED             Alasan wajib; status belum berubah sebelum approval

  A06                     Approve RETIRED            Audit tersedia; edit dan picker WR/WO baru diblokir

  A07                     Import campuran            Jumlah konsisten, error report dapat digunakan, retry tidak menduplikasi

  A08                     Export filter              Isi sesuai filter dan scope, bukan hanya halaman aktif

  A09                     QR                         Preview sesuai cetak; scan berhasil pada perangkat nyata

  A10                     Network gagal              Input/pilihan relevan dipertahankan; Retry tidak menggandakan mutasi

  A11                     Keyboard & screen reader   Semua alur utama dapat selesai tanpa mouse

  A12                     Responsive                 320, 375, 768, 1024, 1440, 1920px; tidak ada overflow halaman

  A13                     Theme                      Token dan kontras seluruh state diuji pada kedua tema

  A14                     Data panjang               Nama/kode/lokasi panjang tidak menutupi aksi; nilai penuh tersedia

  A15                     Selection                  Scope pilihan eksplisit; tidak ada aksi massal pada aset tak dipilih

  A16                     Concurrent update          Konflik terlihat; tidak ada overwrite diam-diam
  -----------------------------------------------------------------------------------------------------------------------------

Metrik bagian 1 merupakan target, bukan hasil terukur. Uji pencarian dengan tugas representatif dan role berbeda; definisikan denominator import sebagai file valid yang memenuhi template. Ukur data invalid lokasi sebagai record yang berhasil tersimpan dengan relasi salah (target nol). Audit coverage = perubahan status tercatat / seluruh perubahan status. Lakukan usability test dan QA sebelum menyatakan target tercapai.

## 19. Handoff dan governance

-   Deliverable desain: token, varian komponen, screen blueprint, state matrix, role matrix, responsive rules, microcopy, acceptance criteria.
-   Prioritas P0: list, detail, create/edit, scope, lifecycle/audit, accessibility dan state dasar. P1: import/export/QR (tetap bagian scope rilis jika diwajibkan bisnis). P2: chart tambahan, integrasi riwayat PM/WO jika modul tersedia.
-   Framework agnostic. Baseline menyebut shadcn/ui, TanStack Table, React Hook Form dan Zod; pilihan library bukan syarat desain dan perlu disesuaikan stack aktual.
-   Product owner menyetujui aturan bisnis; designer menjaga token dan pola; engineering memverifikasi feasibility/server contract; QA menguji acceptance criteria. Perubahan token atau workflow wajib dicatat bersama alasan dan dampak.
-   Dokumen tidak mengklaim audit implementasi, pengujian aksesibilitas, atau validasi printer telah dilakukan.

## 20. Review lintas perspektif --- baseline vs revisi

  ------------------------------------------------------------------------------------------------------------------------------------------
  Temuan baseline                        Risiko                                        Keputusan revisi
  -------------------------------------- --------------------------------------------- -----------------------------------------------------
  RETIRED berwarna merah seperti error   Makna status bercampur                        Netral; danger untuk error/aksi berisiko

  Semua aksi disabled harus terlihat     Clutter dan potensi pengungkapan permission   Bedakan unauthorized dan temporarily unavailable

  KPI klik tanpa definisi scope          Angka dan hasil filter membingungkan          KPI mengikuti filter selain status

  Enam filter satu baris                 Overflow desktop kecil                        Toolbar adaptif dan panel filter tambahan

  Approval tanpa state terpisah          Status berubah prematur                       Pending approval terpisah dari lifecycle

  Partial import tanpa kebijakan retry   Duplikasi dan kehilangan konteks              Review eksplisit, retry baris gagal

  Token tidak mencakup pasangan state    Inkonsistensi tema dan kontras                Token semantik foreground/background

  WCAG hanya checklist umum              Sulit diverifikasi                            Acceptance keyboard, reflow, target, focus

  Folder dan library spesifik            Mengunci stack tanpa kebutuhan                Spesifikasi framework agnostic

  QR tanpa ukuran/payload jelas          Cetak gagal atau akses tidak sah              Ukuran usulan, uji fisik, autentikasi tetap berlaku
  ------------------------------------------------------------------------------------------------------------------------------------------

Review ini merupakan sintesis analitis beberapa perspektif, bukan hasil kerja reviewer independen.

## 21. Open decisions --- wajib dikonfirmasi

  ----------------------------------------------------------------------------------------------------------------------------------------
  Keputusan                               Default usulan / batas                                                  Dampak
  --------------------------------------- ----------------------------------------------------------------------- ------------------------
  OUT_OF_SERVICE → ACTIVE                 Diizinkan hanya setelah role dan alasan disepakati                      Workflow status

  Pemohon dan approver RETIRED            Admin mengajukan, Chief menyetujui; separation of duties                Audit/permission

  Format asset_code/no_asset              Jangan mengarang regex; asset_code unik dan immutable                   Form/import

  Import update existing                  Create-only sampai aturan upsert disetujui                              Integritas data

  QR payload                              URL detail terautentikasi sebagai usulan; jangan memuat data sensitif   Scan dan keamanan

  Scope role dan permission belum jelas   Deny by default                                                         Seluruh permukaan data

  Batas file, ukuran label, printer       Tampilkan batas backend; label 50 × 30 mm hanya usulan                  Import/print

  Field wajib selain yang eksplisit       Nama/kategori/tipe usulan wajib; teknis opsional                        Validasi

  Dark mode dan density                   Didukung dalam spesifikasi; prioritas rilis perlu persetujuan           Handoff
  ----------------------------------------------------------------------------------------------------------------------------------------

**Sumber:** dokumen design.md --- Asset Management (/assets) yang diberikan pengguna. Bagian 1--13 mempertahankan struktur dan kebutuhan inti dengan koreksi konsistensi; bagian 14--21 merupakan perluasan dan keputusan desain usulan berdasarkan praktik umum SaaS, accessibility dan data-heavy UX. Tidak ada riset eksternal atau pengujian produk aktual dalam revisi ini.
