# Design Specification — Engineer.PU: Work Request Management

## 1. Ringkasan Proyek
* **Produk:** Engineer.PU (Computerized Maintenance Management System / CMMS untuk *Building & Facility Engineering*)
* **Modul / Halaman:** Work Request Management (Register, Detail, Create/Edit Draft, Triage/Review, Approval, Conversion to Work Order, History & Audit Trail)
* **Tujuan Utama:** Menjadikan Work Request sebagai *single entry point* yang cepat untuk pelaporan, namun tetap tegas, transparan, dan patuh pada *workflow* serta otorisasi peran (`SUPERVISOR`, `BUILDING_MANAGER`, `CHIEF`, `ADMIN`, `TECHNICIAN`).

---

## 2. Analisis Referensi & Strategi Adaptasi
* **Referensi:** `image_bfabdd.jpg` (dashboard analitik finansial modern berbasis *card-based UI*)
* **Elemen yang Dipertahankan:**
  * *Left rail* (sidebar ikon tipis) dengan *active state* jelas.
  * *Top bar* dengan *global search* (`⌘K`), *primary action dropdown*, notifikasi, dan profil.
  * *Grid* modular berbasis *card* dengan *padding* lega, *border* halus, dan sudut membulat (*rounded corners*).
  * Tipografi bersih dengan latar abu-abu terang/putih dan teks gelap ber-kontras tinggi.
* **Penyesuaian untuk CMMS (Tidak Dipakai Mentah-mentah):**
  * Mengubah nuansa *consumer-grade fintech* (tenang, ringan, multi-warna) menjadi **presisi teknis** untuk sistem *engineering* gedung yang kritis dan berlapis otorisasi.
  * Meningkatkan kepadatan informasi yang terstruktur untuk mendukung *lifecycle* ketat:
    `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` → `NEED_INFORMATION` → `APPROVED` / `REJECTED` → `CONVERTED` → `RESOLVED` → `CLOSED` / `CANCELLED`
  * Memisahkan secara tegas data pelapor asli (*reported*), validasi reviewer (*validated*), dan keputusan *approval* (mencegah *self-approval*, memisahkan *requested* vs *validated priority*, serta mewajibkan alasan saat *reject/cancel*).
  * Mendukung relasi konteks fisik & aset yang kondisional (`Building` wajib, `Floor`/`Room`/Asset opsional untuk fasilitas umum), nomor `WR-YYYYMM-NNNNN`, *server-side filtering/sorting/pagination*, dan ekspor terotorisasi.

---

## 3. Arah Visual & Design Tokens
* **Arah:** *Enterprise Utility Clean* — *card* ber-border tipis, *whitespace* terukur, dan *visual restraint* agar warna tidak saling berebut.
* **Tipografi:**
  * Sans-serif bersih untuk UI dan narasi.
  * **`tabular-nums` (tabular numerals)** wajib digunakan untuk nomor `WR-YYYYMM-NNNNN`, metrik, tanggal, dan *timestamp* audit.
* **Semantik Warna:**
  * **Neutral Slate:** Latar belakang, border, metadata, label, dan *audit log*.
  * **Indigo / Primary Accent:** *Active state* navigasi dan aksi utama.
  * **Warna Semantik Terbatas (Status & Prioritas):** Hanya digunakan pada *status pill*, *priority badge*, dan indikator kritis (`EMERGENCY`, `HIGH`, `NEED_INFORMATION`, `APPROVED`, `REJECTED` / `CANCELLED`).

---

## 4. Arsitektur Informasi & Pola Layar

### 4.1 Work Request Register (List View)
* **Filter Bar (Server-side):** Status, kategori, tipe, prioritas (*requested* / *validated*), *building*, *date range*, dan pencarian nomor `WR-YYYYMM-NNNNN` atau judul.
* **Kontrol Tabel:** *Sorting*, *server-side pagination*, dan tombol ekspor terotorisasi.
* **Struktur Baris:** ID/Nomor WR, *Building* scope, *status lifecycle* (*badge*), *linked WO* (jika sudah dikonversi), dan *last updated*.

### 4.2 Create / Edit Draft (Wizard / Sectioned Form)
* Pengelompokan logis sesuai struktur data:
  1. Identifikasi & Klasifikasi
  2. Lokasi (*Building* utama wajib; *Floor*/*Room* kondisional)
  3. Aset (opsional untuk *general facilities*)
  4. Masalah & Lampiran
* Menyertakan *helper* validasi dan indikator *draft state* agar pelapor memahami field wajib sebelum *submit*.

### 4.3 Work Request Detail & Workspace (Split / Tabbed Layout)
* **Header Persisten:**
  * Nomor `WR-YYYYMM-NNNNN`
  * *Status badge*
  * *Requested vs validated priority*
  * *Linked Work Order badge*
  * *Contextual action bar* (hanya memunculkan transisi yang valid sesuai peran & status)
* **Panel Konten Terpisah:**
  * *Original Requester Input* (data asli pelapor, tidak tertimpa)
  * *Reviewer Triage & Assessment* (hasil validasi & catatan teknis)
  * *Approval Record* (keputusan, aktor, dan *rejection/cancellation reason* wajib)
  * *Resolution / WO Integration*
* **Timeline & Audit Trail:** Riwayat perubahan status, *versioning*, aktor, *timestamp*, dan catatan alasan dalam urutan kronologis.

---

## 5. Aturan UX & Keamanan Interaksi
* **Anti-ambiguitas Status:** Transisi sensitif (`REJECT`, `CANCEL`, `NEED_INFORMATION`, `CONVERT TO WO`) wajib membuka *modal/drawer* konfirmasi dengan kolom alasan/catatan.
* **Perlindungan Otorisasi di UI:** Sembunyikan atau nonaktifkan aksi yang melanggar aturan (seperti *self-approval* atau transisi ilegal), disertai penjelasan singkat mengapa aksi tersebut terkunci.
* **Responsivitas:**
  * **Layar sempit (mobile):** *Register* ditampilkan sebagai ringkasan *card* per WR yang mudah dipindai.
  * **Desktop:** Tampilan *review/approval* mengutamakan perbandingan data berdampingan (*side-by-side*).

---

## 6. Deliverables & Kriteria Sukses
### Deliverables
* *Design system tokens* (warna semantik, tipografi, *spacing*, *badges*).
* *Wireframe / UI* untuk: Register, Form Draft, Detail + Triage Drawer.
* Spesifikasi *empty*, *error*, *locked*, dan *component states*.

### Kriteria Sukses
* Reviewer dapat membedakan data pelapor (*reported*) vs hasil validasi (*validated*) dalam sekali lihat.
* Kesalahan transisi status atau alasan kosong terminimalisir melalui konfirmasi kontekstual.
* Pencarian, pemantauan *lifecycle*, hingga konversi ke Work Order berjalan cepat tanpa mengorbankan kejelasan jejak audit.