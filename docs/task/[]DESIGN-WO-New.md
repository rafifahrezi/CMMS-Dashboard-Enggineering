# DESIGN.md — Form Buat Work Order Baru

Dokumen ini mendefinisikan sistem desain, spesifikasi komponen, dan aturan interaksi untuk halaman **Buat Work Order Baru** berdasarkan wireframe `Create_Work Order.png`.

---

## 1. Prinsip Desain (Clean Utility-First)
- **Fungsional & Ringkas:** Mengutamakan kejelasan input data operasional tanpa elemen dekoratif berlebihan, *gradient*, atau bayangan (*drop shadow*) tebal.
- **Satu Kolom Terfokus:** Formulir disusun vertikal satu kolom agar alur pemindaian mata (*visual scanning*) lurus dari atas ke bawah.
- **Kontras & Keterbacaan:** Menggunakan warna netral untuk permukaan dan teks, serta satu warna biru solid khusus untuk aksi utama (*primary action*).

---

## 2. Design Tokens

### A. Palet Warna
| Token | Nilai Hex | Penggunaan |
| :--- | :--- | :--- |
| `bg-canvas` | `#FFFFFF` | Latar belakang utama halaman |
| `bg-input` | `#FFFFFF` / `#F8FAFC` | Latar belakang field input |
| `text-primary` | `#0F172A` | Judul halaman, label field, teks input aktif |
| `text-muted` | `#64748B` | Subjudul/metadata, helper text, placeholder |
| `border-default` | `#CBD5E1` | Garis tepi (*hairline border*) field input |
| `border-focus` | `#0284C7` | Garis tepi & focus ring saat field aktif |
| `brand-primary` | `#0284C7` | Latar tombol **Simpan Work Order** |
| `brand-primary-hover` | `#0369A1` | State hover tombol utama |
| `btn-secondary-bg` | `#F1F5F9` | Latar tombol **Batal** |
| `btn-secondary-text` | `#334155` | Teks tombol **Batal** |
| `danger` | `#DC2626` | Tanda wajib isi (`*`) & pesan error validasi |

### B. Tipografi
- **Font Family:** `Inter` atau `Plus Jakarta Sans` (sans-serif modern).
- **Heading Halaman:** `24px` (`1.5rem`), `font-bold` (`700`), `tracking-tight`, warna `text-primary`.
- **Subjudul / Metadata:** `13px–14px`, `font-normal` (`400`), warna `text-muted`.
- **Label Field:** `13px–14px`, `font-semibold` (`600`), warna `text-primary`.
- **Teks Input & Tombol:** `14px`, `font-normal` (`400`) untuk input dan `font-semibold` (`600`) untuk tombol.

### C. Spacing & Radius
- **Container Max-Width:** `640px` – `720px` (rata tengah atau kiri sesuai layout shell aplikasi).
- **Padding Halaman:** `24px` (mobile) / `32px–40px` (desktop).
- **Jarak Antar Field:** `20px` (`space-y-5`).
- **Jarak Label ke Input:** `6px` – `8px`.
- **Tinggi Input & Tombol:** `40px` – `44px`.
- **Border Radius:** `6px` – `8px` (`rounded-md` / `rounded-lg`) untuk seluruh input dan tombol.

---

## 3. Anatomi Halaman & Spesifikasi Field

### A. Header Halaman
- **Judul:** `Buat Work Order Baru`
- **Metadata / Subjudul:** `Mode Convert WR / Pembuatan Manual • Building otomatis snapshot dari aset`

### B. Daftar Field Formulir
| No | Label | Tipe UI (Upgrade dari Wireframe) | Wajib | Contoh Nilai / Format | Catatan Perilaku |
| :- | :--- | :--- | :-: | :--- | :--- |
| 1 | **Tipe WO** | Select Dropdown | Ya (`*`) | `CM (Corrective Maintenance)` | Pilihan tipe maintenance (CM, PM, dll.) |
| 2 | **Aset (Hanya SELECTABLE)** | Searchable Combobox / Select | Ya (`*`) | `AHU-01 — Air Handling Unit Lt. 3` | Hanya memuat aset berstatus `SELECTABLE`. Otomatis menyalin data *building* sebagai snapshot. |
| 3 | **Judul Pekerjaan** | Text Input | Ya (`*`) | `Perbaikan kebocoran pipa drain AC` | Ringkas dan jelas. |
| 4 | **Prioritas** | Select Dropdown / Segmented Control | Ya (`*`) | `HIGH` | Opsi: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. |
| 5 | **Jatuh Tempo (WIB)** | DateTime Picker | Tidak | `29 Des 2026, 17:00` | Gunakan format lokal Indonesia dan sertakan keterangan zona waktu `WIB`. |
| 6 | **Estimasi Biaya (Rp)** | Numeric Input | Tidak | `1.500.000` | Hanya menerima angka positif (`>= 0`), auto-format pemisah ribuan (titik). |
| 7 | **Flag Khusus** | Checkbox Group (Horizontal) | Tidak | `[ ] Darurat (Emergency)` & `[x] Butuh Shutdown` | Ubah representasi teks pada wireframe menjadi komponen checkbox interaktif asli. |

### C. Footer Aksi
- **Perataan:** Rata kanan (`justify-end`), jarak antar tombol `12px` (`gap-3`).
- **Urutan Tombol:**
  1. **Batal** (Secondary button) — mengembalikan pengguna ke halaman sebelumnya atau menutup modal/drawer.
  2. **Simpan Work Order** (Primary button) — memicu validasi dan pengiriman data.

---

## 4. State Komponen & Validasi
- **Default:** Border `border-default`, latar bersih.
- **Focus:** Border berubah ke `border-focus` dengan ring halus `2px`.
- **Error:** Border `danger`, tampilkan pesan error singkat tepat di bawah field (contoh: *"Judul pekerjaan wajib diisi"*).
- **Disabled / Read-only:** Opacity `60%`, cursor `not-allowed`.
- **Submitting / Loading:** Tombol **Simpan Work Order** dinonaktifkan sementara dan label berubah menjadi `Menyimpan...` dengan spinner kecil.

---

## 5. Catatan Struktur Payload (Referensi Developer)
Saat tombol **Simpan Work Order** ditekan dan validasi lolos, payload minimal yang dikirim ke backend:

```json
{
  "woType": "CM",
  "assetId": "AHU-01",
  "buildingSnapshot": "Gedung Utama Lt. 3",
  "title": "Perbaikan kebocoran pipa drain AC",
  "priority": "HIGH",
  "dueDate": "2026-12-29T17:00:00+07:00",
  "estimatedCost": 1500000,
  "flags": {
    "isEmergency": false,
    "requiresShutdown": true
  }
}