# Rekomendasi Perbaikan Design — Modul Master Data

**Sumber:** audit design modul Master Data (13 temuan utama, audit WCAG 2.2 AA, audit responsive, audit state, scorecard 14 area).
**Target:** WCAG 2.2 AA · satu sistem design token · scanable · padat tetapi tenang · responsif desktop-first.
**Estimasi total:** 4–6 hari kerja (dirinci di §2).

---

## 0. Cara membaca dokumen ini

- Setiap temuan punya **ID stabil** (`F-xx` temuan utama, `A-xx` aksesibilitas tambahan, `S-xx` state, `R-xx` responsive, `T-xx` token/skala) agar bisa dipakai sebagai referensi tiket, commit, atau PR.
- Setiap temuan memakai pola ringkas: **Bukti → Dampak → Rekomendasi → Kode referensi → Kriteria lulus**.
- **Kode di dokumen ini adalah referensi best-practice**, bukan hasil membaca source Anda. Saya tidak memiliki akses ke repo, sehingga nama variabel dan struktur komponen perlu disesuaikan; rujukan `file:baris` mengikuti kutipan audit.
- Semua blok kode `tsx`/`ts`/`css` di dokumen ini sudah **lolos pemeriksaan sintaks (esbuild)**, dan skrip kontras di §12 **sudah dijalankan** dengan hasil yang ditampilkan apa adanya.
- Semua rasio kontras dihitung ulang dengan formula WCAG. Angka baseline audit Anda (4,32:1 dan 2,06:1) **terkonfirmasi persis**.

---

## 1. Ringkasan eksekutif

Tiga temuan High punya sifat yang berbeda, sehingga obatnya juga berbeda:

| Temuan | Sifat masalah | Obat | Biaya |
|---|---|---|---|
| **F-02** Indikator fokus dimatikan | Kesalahan CSS murni | Hapus `outline: none`, pasang satu aturan `:focus-visible` global | Menit |
| **F-03** Teks muted 10px gagal AA | Nilai token + lantai ukuran | Naikkan teks sekunder ke `#5b6b7f` (5,45:1), tetapkan lantai teks 12px | Menit |
| **F-01** Form edit di dalam `<td>` | Kesalahan struktur komponen | Pindahkan form ke **baris ekspansi selebar tabel** | Setengah hari |

Dua dari tiga High selesai **hanya dengan CSS dalam satu gelombang**, bersama enam temuan lain (F-04, F-07, F-10, F-12, F-13, A-01). Sisanya bersifat struktural dan dikerjakan setelahnya.

### Pemetaan ke prinsip design Anda

| Prinsip | Perbaikan yang menggerakkannya |
|---|---|
| 3 · Konsisten (design token) | F-06 satu palet, F-04 token font hidup, T-01 skala spasi/elevation |
| 4 · Scanable | Angka rata kolom (`tabular-nums`), CTA utama yang jelas (F-11), kolom menyusut di layar sempit (R-01) |
| 5 · Padat tetapi tenang | Lantai ukuran teks (F-03), satu-satunya tombol terisi per layar (F-11), form edit tidak lagi memaksa scroll (F-01) |
| 6 · Aksesibel (WCAG 2.2 AA) | F-02, F-03, A-01, A-02, F-08, F-09, F-05 |
| 7 · Responsif | F-01, R-01, R-02, R-03 |

---

## 2. Urutan pengerjaan — empat gelombang

Urutan disusun berdasarkan **risiko × biaya**: yang murah dan berisiko tinggi dikerjakan lebih dulu.

| Gelombang | Lingkup | Temuan | Estimasi | Kriteria keluar |
|---|---|---|---|---|
| **1 · Perbaikan cepat** | CSS + util kecil, tanpa mengubah struktur komponen | F-02, F-03, F-04, F-07, F-10, F-12, F-13, A-01 | ½–1 hari | axe: 0 pelanggaran kontras & fokus. Keyboard walkthrough §13 langkah 1 lulus. |
| **2 · Struktural** | Form, umpan balik, navigasi | F-01, F-08, F-09, F-05, F-11 | 1–2 hari | Ubah data nyaman pada lebar 600px tanpa scroll tabel. Error validasi menyebut field. Simpan perubahan memberi pesan. |
| **3 · Ketahanan** | Token, dialog, state | F-06, A-02, S-01, S-02, T-01 | 1–2 hari | `check-contrast` berjalan di CI. Dialog menahan Tab dan mengembalikan fokus. Skeleton tampil saat memuat. |
| **4 · Responsif lanjutan** | Tabel pada layar sempit | R-01, R-02, R-03, S-03 | ½–1 hari | Aksi baris terjangkau di lebar 390px tanpa scroll jauh. |

Gelombang 1–2 sudah menutup seluruh temuan **High** dan sebagian besar **Medium**. Gelombang 3–4 mencegah masalah kambuh.

---

## 3. Peta temuan → ID

Setiap baris audit Anda memiliki ID di dokumen ini.

| Sumber audit | Isi | ID |
|---|---|---|
| Top 3 #1 / Temuan #1 | Form edit di dalam `<td>` + `nowrap` | **F-01** |
| Top 3 #2 / Temuan #2 | `outline: none` + border fokus 2,06:1 | **F-02** |
| Top 3 #3 / Temuan #3 | `--muted` 4,32:1 pada 10px | **F-03** |
| Temuan #4 | `--font-ui` dideklarasikan, `body` memakai Arial | F-04 |
| Temuan #5 | Tanpa breadcrumb; redirect `/profile` vs `AccessDenied` | F-05 |
| Temuan #6 | Dua palet kembar + hex hardcoded | F-06 |
| Temuan #7 | Kode error mentah ditampilkan | F-07 |
| Temuan #8 | `noValidate` + error generik tanpa field | F-08 |
| Temuan #9 | Edit sukses tanpa pesan | F-09 |
| Temuan #10 | `Intl.DateTimeFormat` tanpa `timeZone` | F-10 |
| Temuan #11 | CTA utama berupa `<summary>` teks | F-11 |
| Temuan #12 | `colSpan={9}` hardcoded | F-12 |
| Temuan #13 | Panah sort sebagai teks | F-13 |
| A11y · tombol aksi baris | Tinggi ±20px (< 24px) | A-01 |
| A11y · modal konfirmasi | Tanpa focus trap & pemulihan fokus | A-02 |
| State #1 | Skeleton loading | S-01 |
| State #6 | Indikator sibuk saat membuka dialog | S-02 |
| State #7 | Transisi antar tab | S-03 |
| Responsive ≤900px / ≤600px | Kolom "Diperbarui", aksi baris jauh | R-01, R-02 |
| Responsive ≤650px | Drawer sidebar | R-03 |
| Scorecard #5 | Skala spasi ad-hoc, `--shadow-*` tak dipakai | T-01 |
| State #3, #4, #5 | Duplikat A-02, F-08, F-13 | — |

---

## 4. Temuan High

### F-01 · Form edit dirender di dalam `<td>` — High

**Bukti.** Form dirender di dalam sel (`master-actions.tsx:514–538`) sementara `td { white-space: nowrap }` (`globals.css:350–355, 328–331`).

**Dampak.** Sel melebar, tabel scroll horizontal, field terjepit. Menyumbat tugas utama "ubah data" pada laptop kecil dan mobile.

**Akar masalah.** Form dua kolom membutuhkan lebar; sel tabel dirancang untuk data pendek. Keduanya tidak mungkin berdamai di dalam satu `<td>`.

**Rekomendasi — baris ekspansi selebar tabel.** Saat mode ubah, render satu `<tr>` tambahan berisi satu `<td colSpan={jumlah kolom}>`. Baris data tetap terlihat di atasnya sehingga konteks terjaga, form mendapat lebar penuh, dan tidak ada scroll horizontal. Pola ini:

- memakai `form-grid` yang sudah Anda miliki (otomatis menjadi 1 kolom di ≤700px),
- mempertahankan semantik tabel (`<tr>` tetap `<tr>`),
- sekaligus menyelesaikan F-12 karena `colSpan` dihitung dari daftar kolom.

Dialog atau side-drawer adalah alternatif yang tepat **hanya bila** form tumbuh melebihi 8 field atau perlu mengedit beberapa baris sekaligus. Untuk 5–7 field, baris ekspansi lebih ringan dan tidak memblokir tabel.

**Kode referensi.**

```tsx
import { Fragment, type ReactNode } from "react";

type MasterRow = { id: string; code: string };

/** Sumber kebenaran kolom — dipakai header, baris, dan colSpan (F-01, F-12). */
const columns = [
  { key: "code", label: "Kode" },
  { key: "name", label: "Nama" },
  { key: "updated", label: "Diperbarui", className: "col-updated" },
  { key: "actions", label: "Aksi", className: "col-action" },
] as const;

type EditableRowsProps = {
  rows: MasterRow[];
  editingId: string | null;
  onToggle: (id: string) => void;
  renderCells: (row: MasterRow) => ReactNode;
  renderForm: (row: MasterRow) => ReactNode;
};

/** Baris data + baris ekspansi selebar tabel saat mode ubah (F-01). */
export function EditableRows({ rows, editingId, onToggle, renderCells, renderForm }: EditableRowsProps) {
  return (
    <tbody>
      {rows.map((row) => {
        const editing = editingId === row.id;
        return (
          <Fragment key={row.id}>
            <tr>
              {renderCells(row)}
              <td className="col-action">
                <button
                  type="button"
                  id={`ubah-${row.id}`}
                  className="table-action"
                  aria-expanded={editing}
                  aria-controls={editing ? `edit-${row.id}` : undefined}
                  onClick={() => onToggle(row.id)}
                >
                  {editing ? "Batal" : "Ubah"}
                </button>
              </td>
            </tr>
            {editing ? (
              <tr className="table-edit-row">
                <td colSpan={columns.length} className="table-edit-cell">
                  <section
                    id={`edit-${row.id}`}
                    className="edit-panel"
                    aria-labelledby={`edit-title-${row.id}`}
                  >
                    <h3 id={`edit-title-${row.id}`}>Ubah {row.code}</h3>
                    {renderForm(row)}
                  </section>
                </td>
              </tr>
            ) : null}
          </Fragment>
        );
      })}
    </tbody>
  );
}

/** Kembalikan fokus ke aksi baris setelah form ditutup (Batal / simpan). */
export function focusRowAction(rowId: string) {
  requestAnimationFrame(() => document.getElementById(`ubah-${rowId}`)?.focus());
}

/** Pindahkan fokus ke field pertama saat form dibuka. */
export function focusEditForm(rowId: string) {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`#edit-${rowId} input, #edit-${rowId} select`)?.focus();
  });
}
```

Gaya pendukung ada di §11 (A.6). Dua properti penting: `.table-edit-cell { white-space: normal }` menimpa `nowrap`, dan `colSpan` dihitung dari `columns.length`.

**Kriteria lulus.**
- [ ] Pada lebar 600px, membuka mode ubah tidak menambah lebar tabel (tidak ada scroll horizontal baru).
- [ ] `aria-expanded` pada tombol "Ubah" bernilai `true` saat form terbuka.
- [ ] Fokus pindah ke field pertama saat dibuka, dan kembali ke tombol "Ubah" baris yang sama saat ditutup.

---

### F-02 · Indikator fokus input dimatikan — High

**Bukti.** `outline: none` pada input filter/form (`globals.css:318, 737`), diganti hanya border `#8bb8ee` yang kontrasnya **2,06:1** terhadap putih (`globals.css:323–326, 747–751`).

**Dampak.** Seluruh pengguna keyboard kehilangan jejak fokus di semua form dan filter. Gagal WCAG 2.4.7 (Focus Visible) dan 1.4.11 (Non-text Contrast, syarat 3:1).

**Rekomendasi.** Jangan pernah menghapus outline tanpa pengganti yang lolos 3:1.

1. **Hapus** kedeklarasi `outline: none` (globals.css:318, 737).
2. Pasang **satu aturan global** `:focus-visible` memakai token warna fokus `#1667df` (**5,20:1** terhadap putih). Warna yang sama aman sebagai latar tombol utama dengan teks putih (5,20:1).
3. Untuk input, select, dan textarea, biarkan ring menempel (`outline-offset: 0`) dan ubah warna border sebagai isyarat kedua, bukan satu-satunya isyarat.
4. Aturan memakai `:where(...)` sehingga spesifisitasnya nol dan komponen bisa menimpa bila benar-benar perlu. Konsekuensinya, aturan lama bernilai `none` **wajib dihapus**, karena spesifisitasnya lebih tinggi dan akan tetap menang.

Pada input teks, `:focus-visible` aktif baik fokus berasal dari keyboard maupun dari klik. Perilaku ini yang diinginkan, karena pengguna perlu melihat di mana mereka mengetik.

**Kriteria lulus.**
- [ ] Setiap berhenti `Tab` menampilkan ring 2px yang jelas; tidak ada elemen yang bisa difokus tanpa indikator.
- [ ] Tidak ada `outline: none` atau `outline: 0` tersisa di stylesheet (dijaga stylelint, §11.0).
- [ ] Elemen yang difokus tidak tertutup header sticky atau kolom sticky (WCAG 2.4.11), diatur lewat `scroll-padding` di §11 (A.9).

---

### F-03 · Teks muted 10px gagal kontras AA — High

**Bukti.** `--muted #6c7b8e` = **4,32:1** di atas putih (minimum 4,5:1), dipakai untuk label filter, toolbar, tab non-aktif, dan deskripsi baris pada 9–12px (`globals.css:11, 298–302, 344, 365–370`).

**Dampak.** Gagal WCAG 1.4.3. Label dan info sekunder sulit dibaca pada proyektor atau layar kontras rendah.

**Rekomendasi — dua langkah, bukan satu.** Menggelapkan warna saja menyelesaikan kepatuhan, tetapi tidak menyelesaikan keterbacaan. Scorecard tipografi bernilai 2 karena "massif 10–12px".

| Langkah | Perubahan | Nilai terukur |
|---|---|---|
| 1 · Warna | Teks sekunder → `#5b6b7f` | **5,45:1** di putih; **5,21:1** di permukaan muted `#f8fafc` |
| 2 · Lantai ukuran | Teks informasi minimal **12px**; teks tabel 13px; body 14px | — |

Catatan: audit memperkirakan `#5b6b7f` ≈ 5,1:1. Perhitungan ulang memberi **5,45:1**, jadi usulan tersebut lebih aman dari yang diperkirakan.

**Risiko yang harus diantisipasi: jangan mengganti `--muted` secara buta.** Bila `--muted` juga dipakai untuk garis (`border-color`, `background`), mengarahkannya ke warna yang lebih gelap membuat semua garis pembatas ikut menggelap dan tampilan menjadi berat. Karena itu pecah perannya (sejalan dengan F-06):

| Peran | Token | Nilai | Syarat |
|---|---|---|---|
| Teks sekunder | `--color-text-secondary` | `#5b6b7f` | ≥ 4,5:1 (WCAG 1.4.3) |
| Garis dekoratif | `--color-border` | `#d7dde5` | tidak disyaratkan |
| Batas kontrol input | `--color-border-control` | `#7c8794` | ≥ 3:1 (WCAG 1.4.11) — **3,65:1** |

Inventarisasi pemakaian dengan perintah di F-06, lalu ganti per properti: `color: var(--muted)` menjadi `--color-text-secondary`; `border-…: var(--muted)` menjadi `--color-border`, atau `--color-border-control` untuk input.

**Kriteria lulus.**
- [ ] `node scripts/check-contrast.mjs` lulus (§12).
- [ ] Tidak ada teks di bawah 12px di modul Master Data.
- [ ] Garis pembatas tabel tidak berubah drastis lebih gelap setelah migrasi.

---

## 5. Temuan Medium

### F-04 · Token font mati — `--font-ui` dideklarasikan tapi `body` memakai Arial

**Bukti.** `globals.css:30` (token dideklarasikan) vs `globals.css:40` (`body` memakai Arial).

**Rekomendasi.** Hidupkan token: `body { font-family: var(--font-ui) }`. Di Next.js, muat Inter lewat `next/font` agar self-host, ter-preload, dan tanpa layout shift:

```tsx
// app/layout.tsx
import type { ReactNode } from "react";
import { Inter } from "next/font/google";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
```

Lalu di CSS: `--font-ui: var(--font-inter), system-ui, …` (§11 A.1). Bila lingkungan build tidak memiliki akses internet, pakai `next/font/local` dengan berkas Inter (lisensi OFL).

**Yang wajib diperiksa setelah pergantian.** Inter dan Arial memiliki metrik yang berbeda. Periksa tinggi baris tabel dan kata yang membungkus di kolom sempit. Tambahkan `font-variant-numeric: tabular-nums` pada tabel agar kode dan tanggal rata kolom (prinsip scanable).

**Kriteria lulus.**
- [ ] Computed `font-family` pada `body` menunjukkan Inter, bukan Arial.
- [ ] Tidak ada pergeseran tata letak yang terlihat setelah font selesai dimuat.

---

### F-05 · Tanpa breadcrumb; izin ditolak → redirect `/profile`

**Bukti.** Modul lain memiliki breadcrumb (`work-order/page.tsx:207–210`). Layout Master Data melakukan `redirect("/profile")` saat tanpa izin (`layout.tsx:15`), sementara halaman lain merender `AccessDenied`.

**Dampak.** Pengguna dipindahkan tanpa pesan dan mengira halaman rusak. Navigasi hierarki tidak konsisten (WCAG 3.2.3).

**Rekomendasi.** Pisahkan dua keadaan yang berbeda:

| Keadaan | Tindakan | Alasan |
|---|---|---|
| **Belum login** | Redirect ke halaman login | Tidak ada yang bisa ditampilkan |
| **Sudah login, tanpa izin** | Render `AccessDenied` berisi pesan dan tautan "Lihat izin saya" ke `/profile` | Halaman tidak "hilang"; pengguna memahami penyebabnya |

```tsx
import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";

export function MasterDataBreadcrumb({ label }: { label: string }) {
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <ol>
        <li>
          <Link href="/master-data">Master Data</Link>
        </li>
        <li>
          <span aria-current="page">{label}</span>
        </li>
      </ol>
    </nav>
  );
}

// page.tsx — izin ditolak dirender, bukan redirect (konsisten dengan modul Work Request)
export function MasterDataDenied() {
  return (
    <AccessDenied
      title="Akses ditolak"
      message="Anda tidak memiliki izin untuk membuka Master Data. Hubungi administrator bila ini keliru."
    />
  );
}
```

**Kriteria lulus.**
- [ ] Pengguna tanpa izin tetap berada di URL Master Data dan melihat pesan penolakan.
- [ ] Breadcrumb tampil dan item terakhir memakai `aria-current="page"`.

---

### F-06 · Dua palet kembar + hex hardcoded

**Bukti.** `--blue` vs `--color-accent`, `--muted` vs `--color-muted` (`globals.css:7–32`); hex literal `#8bb8ee`, `#0f56bd`, `#f8fafc` (`globals.css:325, 135`).

**Dampak.** Mengubah warna global berisiko, dan kontras bisa gagal tanpa sengaja karena ada banyak sumber kebenaran.

**Rekomendasi — tiga lapis + dua penjaga.**

1. **Primitif** (skala mentah, tidak dipakai langsung) → **Semantik** (yang dipakai komponen: `--color-text`, `--color-accent`, `--color-border-control`, dan lainnya) → **Alias migrasi** (`--muted`, `--blue` menunjuk ke token semantik) agar tidak ada yang rusak selama migrasi.
2. Inventarisasi, lalu pindahkan pemakaian sampai alias tidak lagi dipakai, kemudian hapus alias.
3. **Penjaga di CI**: skrip kontras (§12) mencegah regresi kontras, dan stylelint mencegah `outline: none` kembali (§11.0).

```sh
# 1) Inventarisasi hex literal — target: hanya tersisa di blok token :root
grep -rnoE "#[0-9a-fA-F]{3,8}\b" --include="*.css" app | sort | uniq -c | sort -rn

# 2) Pemakaian alias lama — harus menuju 0 sebelum alias dihapus
grep -rnE "var\(--(muted|blue)\)" app

# 3) Pemakaian --muted per properti — teks → --color-text-secondary; border → --color-border(-control)
grep -rnE "(color|border[a-z-]*):[^;]*var\(--muted\)" --include="*.css" app
```

Definisi token lengkap ada di §11 (A.1).

**Kriteria lulus.**
- [ ] Perintah #2 menghasilkan nol baris; alias dihapus.
- [ ] Hex literal hanya ada di blok `:root`.
- [ ] `check-contrast` masuk ke pipeline CI dan lulus.

---

### F-07 · Kode error mentah ditampilkan

**Bukti.** `Gagal memuat {label} ({list.code})` membuat pengguna melihat "Gagal memuat Gedung (FORBIDDEN)" (`page.tsx:408`).

**Rekomendasi.** Pesan manusiawi per kode; kode mentah hanya ke log server. Sertakan aksi keluar ("Coba lagi").

```ts
// lib/errors/copy.ts — pesan manusiawi; kode mentah hanya ke log
const LOAD_ERROR_COPY: Record<string, string> = {
  NOT_FOUND: "Data tidak ditemukan atau sudah dihapus.",
  FORBIDDEN: "Anda tidak memiliki izin untuk melihat data ini.",
  NETWORK: "Tidak dapat terhubung ke server. Periksa koneksi Anda, lalu coba lagi.",
};

export function loadErrorCopy(code?: string): string {
  return LOAD_ERROR_COPY[code ?? ""] ?? "Terjadi kesalahan saat memuat data. Coba beberapa saat lagi.";
}
```

```tsx
import { loadErrorCopy } from "@/lib/errors/copy";

type LoadErrorProps = { code?: string; onRetry: () => void };

/** Dipakai menggantikan "Gagal memuat {label} ({list.code})". Log kode di titik fetch, bukan saat render. */
export function LoadError({ code, onRetry }: LoadErrorProps) {
  return (
    <div role="alert" className="notice notice-error">
      {loadErrorCopy(code)} <button type="button" onClick={onRetry}>Coba lagi</button>
    </div>
  );
}
```

**Kriteria lulus.**
- [ ] Tidak ada kode teknis (`FORBIDDEN`, `NOT_FOUND`, dan lainnya) yang tampil di UI.
- [ ] Kode asli tetap tercatat di log server untuk debugging.

---

### F-08 · `noValidate` + error generik tanpa menyebut field

**Bukti.** `noValidate` pada form create/edit (`master-actions.tsx:349, 515`) padahal ada `required`/`pattern` (`:103, :147`); error hanya "Input tidak valid".

**Dampak.** Pengguna tidak tahu field mana yang salah. Gagal WCAG 3.3.1 (Error Identification) dan 3.3.3 (Error Suggestion).

**Rekomendasi.** Validasi server tetap menjadi sumber kebenaran (ini sudah benar). Yang perlu ditambahkan adalah **pengembalian error per-field** dan **pengaitannya ke input** melalui ARIA.

1. Aksi server mengembalikan `fieldErrors: Record<fieldId, pesan>`.
2. Setiap input menerima `aria-invalid` dan `aria-describedby` yang menunjuk ke elemen pesan.
3. Setelah submit gagal, **fokus pindah ke field tidak-valid pertama**, sehingga pembaca layar langsung membaca label dan pesan error field tersebut.
4. Pesan spesifik dan dapat ditindaklanjuti, dalam bahasa Indonesia: "Kode wajib diisi." · "Kode hanya boleh berisi huruf, angka, titik, strip (-), atau underscore (_)."

Hindari memasang `role="alert"` pada **setiap** pesan field karena akan menghasilkan beberapa pengumuman bersamaan. Pilih salah satu: fokus ke field pertama (disarankan), **atau** satu ringkasan `role="alert"` di atas form yang mendaftar field bermasalah.

```ts
// lib/validation.ts — hasil aksi server membawa error per-field (WCAG 3.3.1, 3.3.3)
export type FieldErrors = Record<string, string>;

export type ActionResult =
  | { ok: true; message: string }
  | { ok: false; fieldErrors: FieldErrors; message: string };

/** Props ARIA untuk input. `id` = kunci fieldErrors agar fokus otomatis bekerja. */
export function fieldAria(id: string, error?: string, hint?: string) {
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  };
}

/** Fokus ke field tidak-valid pertama — panggil setelah submit gagal. */
export function focusFirstInvalid(fieldErrors: FieldErrors) {
  const first = Object.keys(fieldErrors)[0];
  if (first) requestAnimationFrame(() => document.getElementById(first)?.focus());
}
```

```tsx
import type { ReactNode } from "react";
import { fieldAria } from "@/lib/validation";

type FieldProps = {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: (aria: ReturnType<typeof fieldAria>) => ReactNode;
};

/** Label + input + hint + error yang saling tertaut via ARIA. */
export function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      {children(fieldAria(id, error, hint))}
      {hint ? (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// Pemakaian:
// <Field id="code" label="Kode" error={fieldErrors.code} hint="Huruf, angka, titik, strip, atau underscore.">
//   {(aria) => <input {...aria} name="code" defaultValue={row.code} required />}
// </Field>
```

`noValidate` **dipertahankan**, karena pesan validasi bawaan browser tidak bisa disesuaikan dengan aturan server. Sebagai gantinya, pesan per-field di atas yang muncul.

**Kriteria lulus.**
- [ ] Submit dengan field kosong: fokus pindah ke field pertama yang salah; pembaca layar membaca nama field dan alasannya.
- [ ] Setiap input yang salah memiliki `aria-invalid="true"` dan `aria-describedby` yang menunjuk ke pesan yang terlihat.

---

### F-09 · Edit sukses tanpa pesan

**Bukti.** `submitEdit` sukses hanya menjalankan `setEditing(false)` + refresh (`master-actions.tsx:431–433`); create sudah memiliki `setSuccess`.

**Rekomendasi.** Sampaikan hasil lewat **region live yang selalu terpasang**. Region yang baru dipasang saat pesan muncul sering tidak diumumkan pembaca layar; region yang sudah ada di DOM dan hanya teksnya berubah selalu diumumkan.

```tsx
/** Region live yang SELALU terpasang — teks kosong saat idle, sehingga setiap
 *  perubahan pasti diumumkan (role="status" berarti aria-live="polite"). */
export function StatusRegion({ message }: { message: string }) {
  return (
    <div role="status" className={message ? "notice notice-success" : "sr-only"}>
      {message}
    </div>
  );
}

// master-actions.tsx — submitEdit (menggantikan setEditing(false) saja)
// if (result.ok) {
//   setEditingId(null);
//   setStatus(`Perubahan "${values.code}" tersimpan.`);
//   refresh();
//   focusRowAction(rowId);   // dari F-01
// }
```

**Kriteria lulus.**
- [ ] Setelah menyimpan, muncul pesan terlihat "Perubahan … tersimpan." yang juga terumumkan pembaca layar.
- [ ] Fokus kembali ke tombol "Ubah" pada baris yang baru diedit.

---

### F-10 · Format tanggal tanpa `timeZone`

**Bukti.** `Intl.DateTimeFormat` tanpa `timeZone` (`page.tsx:24–27`); modul work-order memakai `Asia/Jakarta` (`work-order/page.tsx:21–25`).

**Dampak.** Timestamp bisa tampil di zona server (UTC), sehingga "Diperbarui" salah tafsir. Selain itu, format yang bergantung pada zona lokal berisiko menimbulkan **mismatch hidrasi** antara hasil server dan klien.

**Rekomendasi.** Satu modul format tanggal untuk seluruh aplikasi, dengan locale dan zona yang ditetapkan eksplisit agar hasilnya deterministik.

```ts
// lib/format/date.ts — satu sumber format tanggal untuk seluruh aplikasi
const WIB = "Asia/Jakarta";

// Pembuat Intl mahal — satu instance per modul, dipakai ulang.
const dateTime = new Intl.DateTimeFormat("id-ID", { timeZone: WIB, dateStyle: "medium", timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("id-ID", { timeZone: WIB, dateStyle: "medium" });

export function formatDateTime(value: string | Date): string {
  return `${dateTime.format(new Date(value))} WIB`;
}

export function formatDate(value: string | Date): string {
  return dateOnly.format(new Date(value));
}
```

Pemakaian: `<time dateTime={row.updatedAt}>{formatDateTime(row.updatedAt)}</time>`. Atribut `dateTime` memberi nilai terbaca mesin, teks memberi nilai terbaca manusia.

**Kriteria lulus.**
- [ ] Tidak ada `Intl.DateTimeFormat` tanpa `timeZone` di modul Master Data.
- [ ] Waktu "Diperbarui" sama dengan yang tampil di modul Work Order untuk data yang sama.

---

## 6. Temuan Low

### F-11 · CTA utama "+ Tambah" berupa `<summary>` teks biru

**Rekomendasi.** Pertahankan semantik disclosure (`<details>`/`<summary>` sudah bisa difokus dan mengumumkan status buka-tutup), tetapi tampilkan `<summary>` sebagai **tombol utama** dan letakkan di baris judul halaman agar sejajar dengan pola halaman lain. Prinsipnya: satu-satunya tombol terisi warna di layar (padat tetapi tenang). Gaya `.create-summary` ada di §11 (A.5): latar `--color-accent` dengan teks putih (**5,20:1**), tinggi minimal 36px.

Mengubah `display` `<summary>` dari `list-item` menghilangkan penanda bawaan. Tambahkan ikon "+" dekoratif dengan `aria-hidden="true"` sebagai pengganti.

### F-12 · `colSpan={9}` hardcoded untuk baris kosong

**Rekomendasi.** Hitung dari daftar kolom. Dengan pola F-01, `colSpan={columns.length}` sudah otomatis benar; pakai sumber yang sama untuk baris kosong.

### F-13 · Panah sort sebagai teks

**Rekomendasi.** `aria-sort` pada `<th>` sudah benar, pertahankan. Tambahkan nama yang bisa diakses pada tautan yang memuat **arah saat ini**, karena pembaca layar membaca teks tautan, bukan selnya.

```tsx
import Link from "next/link";

type SortDir = "asc" | "desc";

type SortLinkProps = {
  href: string;
  label: string;
  current?: SortDir;
};

/** Tautan sort: arah diumumkan lewat nama yang bisa diakses (F-13, WCAG 4.1.2). */
export function SortLink({ href, label, current }: SortLinkProps) {
  const state =
    current === "asc" ? "sekarang urut naik" : current === "desc" ? "sekarang urut turun" : "belum diurutkan";
  return (
    <Link href={href} aria-label={`Urutkan menurut ${label}, ${state}`}>
      {label}
      <span aria-hidden="true">{current === "asc" ? " ↑" : current === "desc" ? " ↓" : ""}</span>
    </Link>
  );
}
```

---

## 7. Aksesibilitas tambahan

### A-01 · Tombol aksi baris di bawah 24px

**Masalah.** Tombol `Ubah`/`Nonaktifkan` tingginya ±20px, sehingga gagal WCAG 2.5.8 Target Size (Minimum) 24×24 CSS px.

**Rekomendasi.** `min-height: 24px; min-width: 24px; padding: 4px 8px` (§11 A.4). Untuk layar sentuh, 32–40px lebih nyaman; 24px adalah batas kepatuhan, bukan target kenyamanan. Perbaikan ini CSS murni dan murah, sehingga masuk Gelombang 1.

### A-02 · Modal konfirmasi: tanpa focus trap dan pemulihan fokus

**Masalah.** Escape dan `autoFocus` sudah ada, tetapi `Tab` lolos ke konten di balik backdrop dan fokus tidak kembali ke tombol pemicu (`master-actions.tsx:540–612`). Gagal WCAG 2.4.3 (Focus Order).

**Rekomendasi.** Pindahkan ke elemen `<dialog>` dengan `showModal()`. Browser menangani hampir semua yang hilang secara bawaan: fokus terkurung di dalam dialog, konten di luar menjadi tidak interaktif, Escape menutup, dan **fokus kembali ke elemen yang sebelumnya difokus** saat ditutup.

```tsx
"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

/**
 * Dialog konfirmasi berbasis <dialog> + showModal(): fokus terkurung, latar
 * tidak interaktif, Escape → onCancel, dan fokus kembali ke pemicu saat ditutup.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(event) => {
        event.preventDefault(); // jangan tutup di luar kendali React
        onClose();
      }}
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm();
        }}
      >
        <h2 id={titleId}>{title}</h2>
        <div id={descId}>{description}</div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Batal
          </button>
          <button type="submit" disabled={busy} aria-busy={busy}>
            {busy ? "Memproses…" : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
```

Dua catatan praktis:

- **Hapus `autoFocus` dari tombol destruktif.** `showModal()` memfokuskan elemen pertama yang bisa difokus. Dengan "Batal" ditempatkan lebih dulu, fokus awal jatuh ke pilihan yang paling aman. Ini praktik terbaik untuk konfirmasi destruktif.
- **Bila pemicu hilang setelah refresh**, kembalikan fokus secara eksplisit ke target yang stabil, misalnya tombol aksi baris dengan `id` yang sama (pola F-01).

---

## 8. State & interaksi

| ID | Kondisi saat ini | Yang diharapkan | Rekomendasi |
|---|---|---|---|
| S-01 | `loading.tsx` hanya teks statis + `aria-busy` | 5–7 baris skeleton | Skeleton non-teks `aria-hidden` + teks `sr-only`; hormati `prefers-reduced-motion` (§11 A.8) |
| S-02 | Tombol nonaktif tanpa indikator selama GET usage | "Memeriksa penggunaan…" | `aria-busy` + label berubah + spinner dekoratif |
| S-03 | Navigasi tab penuh tanpa indikator | Transisi jelas, scroll ke atas | Sudah tercakup: `loading.tsx` (S-01) menjadi transisi; `<Link>` App Router mengembalikan scroll ke atas secara bawaan, cukup diverifikasi |

```tsx
// app/master-data/loading.tsx
const ROWS = 6;

export default function Loading() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Memuat data master…</span>
      {/* placeholder visual — disembunyikan dari pembaca layar */}
      <div className="skeleton-table" aria-hidden="true">
        {Array.from({ length: ROWS }, (_, i) => (
          <div key={i} className="skeleton-row" />
        ))}
      </div>
    </div>
  );
}
```

```tsx
import type { ReactNode } from "react";

type BusyButtonProps = {
  busy: boolean;
  idleLabel: ReactNode;
  busyLabel: ReactNode;
  onClick: () => void;
};

/** Tombol aksi dengan state sibuk yang terlihat dan terbaca pembaca layar (S-02). */
export function BusyButton({ busy, idleLabel, busyLabel, onClick }: BusyButtonProps) {
  return (
    <button type="button" className="table-action" onClick={onClick} disabled={busy} aria-busy={busy}>
      {busy ? (
        <>
          <span className="spinner" aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        idleLabel
      )}
    </button>
  );
}
```

Catatan S-03: bila tab memakai `scroll={false}` atau `router.push` manual, tambahkan `window.scrollTo(0, 0)` setelah navigasi selesai.

---

## 9. Responsive

| ID | Breakpoint | Masalah | Rekomendasi |
|---|---|---|---|
| R-01 | ≤900px | Tabel 6–7 kolom tetap `nowrap`; scroll horizontal makin terasa | Sembunyikan kolom "Diperbarui" di layar sempit (`display: none` pada `th`/`td` berkelas `col-updated`). Informasi tetap tersedia di layar lebih lebar |
| R-02 | ≤600px | Aksi baris di ujung kanan harus di-scroll jauh | Jadikan kolom aksi **sticky kanan** (`position: sticky; right: 0`) dengan latar opak dan bayangan tipis sebagai isyarat. Daftar kartu di mobile bersifat opsional |
| R-03 | ≤650px | Sidebar disembunyikan (AppShell); diasumsikan ada drawer | **Verifikasi**: tombol menu dapat dijangkau keyboard, `aria-expanded` benar, Escape menutup, fokus masuk ke drawer dan kembali ke tombol menu |

**Catatan R-02.** `position: sticky` pada sel tabel memerlukan `border-collapse: separate`. Ubah menjadi `separate` dengan `border-spacing: 0`, lalu gambar garis dengan `border-bottom` pada sel (§11 A.9). Kolom sticky dapat menutupi sel yang sedang difokus; atasi dengan `scroll-padding` pada pembungkus scroll. Daftar kartu di mobile lebih ramah sentuh tetapi memerlukan markup tambahan, dan nilai tambahnya baru terasa setelah R-01 dan R-02 selesai.

---

## 10. Skala spasi & elevation

### T-01 · Skala spasi ad-hoc dan `--shadow-*` tidak dipakai di modal

**Rekomendasi.** Tetapkan skala spasi basis 4px sebagai token (`--space-1` sampai `--space-8`) dan satu token bayangan modal (`--shadow-modal`), lalu ganti nilai piksel literal (6–40px) secara bertahap. Definisi ada di §11 (A.1); penerapan pada dialog ada di §11 (A.7). Ini perbaikan kosmetik berisiko rendah yang cocok dikerjakan bersamaan dengan F-06.

---
## 11. Patch terpadu `globals.css`

### 11.0 Baris yang wajib dihapus atau diganti

| Lokasi (dari audit) | Kondisi saat ini | Tindakan |
|---|---|---|
| `globals.css:318`, `:737` | `outline: none` pada input | **Hapus** |
| `globals.css:323–326`, `:747–751` | Border fokus `#8bb8ee` hardcoded | Ganti ke `var(--color-focus)` |
| `globals.css:11` | `--muted: #6c7b8e` | Arahkan ke alias `--color-text-secondary` **setelah** inventarisasi F-06 |
| `globals.css:40` | `body { font-family: Arial }` | Ganti ke `var(--font-ui)` |
| `globals.css:135` | Hex `#0f56bd` hardcoded | `var(--color-accent-hover)` |
| `globals.css:7–32` | `--blue` dan `--color-muted` kembar | Konsolidasi ke satu palet (A.1) |

Agar `outline: none` tidak kembali, tambahkan aturan stylelint berikut. Bila ada kasus yang memang perlu (indikator fokus kustom), tim Anda wajib menandainya secara eksplisit dengan komentar `stylelint-disable-next-line` beserta alasannya:

```json
{
  "rules": {
    "declaration-property-value-disallowed-list": {
      "/^outline$/": ["none", "0"]
    }
  }
}
```

### 11.1 Blok patch lengkap

```css
/* ==========================================================================
   PATCH globals.css — Modul Master Data
   Urutan: token → fokus → tipografi → target → komponen → tabel responsif
   Baris lama yang wajib dihapus/diganti terdaftar di §11.0.
   ========================================================================== */

/* — A.1 Token tunggal: primitif → semantik → alias migrasi (F-03, F-06, T-01) — */
:root {
  /* primitif — jangan dipakai langsung di komponen */
  --blue-600: #1667df;
  --blue-700: #0f56bd;
  --gray-50: #f8fafc;
  --gray-300: #d7dde5;
  --gray-500: #7c8794;
  --gray-700: #5b6b7f;
  --gray-900: #1f2933;
  --red-700: #b42318;

  /* semantik — satu-satunya lapis yang dipakai komponen */
  --color-accent: var(--blue-600);
  --color-accent-hover: var(--blue-700);
  --color-on-accent: #ffffff;
  --color-text: var(--gray-900);
  --color-text-secondary: var(--gray-700);
  --color-danger: var(--red-700);
  --color-surface: #ffffff;
  --color-surface-muted: var(--gray-50);
  --color-border: var(--gray-300);
  --color-border-control: var(--gray-500);
  --color-focus: var(--blue-600);

  /* tipografi (F-03, F-04) */
  --font-ui: var(--font-inter), system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
  --text-xs: 0.75rem;   /* 12px — batas bawah teks informasi */
  --text-sm: 0.8125rem; /* 13px — teks tabel */
  --text-md: 0.875rem;  /* 14px — body padat */
  --text-lg: 1rem;

  /* skala spasi (basis 4px) & elevation (T-01) */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --shadow-modal: 0 12px 32px rgb(15 23 42 / 0.18), 0 2px 8px rgb(15 23 42 / 0.1);

  /* alias migrasi — hapus setelah grep var(--muted) / var(--blue) = 0 */
  --muted: var(--color-text-secondary);
  --blue: var(--color-accent);
}

body {
  font-family: var(--font-ui); /* F-04 */
  font-size: var(--text-md);
  color: var(--color-text);
}

table {
  font-variant-numeric: tabular-nums; /* kode & tanggal rata kolom */
}

/* — A.2 Fokus: satu aturan global (F-02). Aturan outline:none yang lama WAJIB dihapus. — */
:where(a, button, input, select, textarea, summary, [tabindex]):focus-visible {
  outline: 2px solid var(--color-focus); /* 5,20:1 di putih — lolos WCAG 1.4.11 */
  outline-offset: 2px;
}

:where(input, select, textarea):focus-visible {
  outline-offset: 0; /* ring menempel di dalam kontrol */
  border-color: var(--color-focus); /* isyarat kedua, bukan satu-satunya */
}

/* — A.3 Lantai ukuran teks sekunder (F-03) — */
td {
  font-size: var(--text-sm);
}

td small,
.filter-field label,
.filter-field small,
.asset-toolbar p {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.tabs button {
  font-size: var(--text-xs); /* warna tab aktif tetap dari aturan [aria-selected] yang sudah ada */
}

/* — A.4 Target minimum 24px (A-01, WCAG 2.5.8) — */
.table-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  min-width: 24px;
  padding: 4px 8px;
  font-size: var(--text-xs);
}

/* — A.5 CTA utama (F-11): satu-satunya tombol terisi warna di layar — */
.create-summary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 16px;
  border-radius: 8px;
  background: var(--color-accent); /* teks putih 5,20:1 */
  color: var(--color-on-accent);
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}

.create-summary::-webkit-details-marker {
  display: none;
}

.create-summary:hover {
  background: var(--color-accent-hover);
}

/* — A.6 Baris ekspansi edit (F-01) — */
.table-edit-cell {
  white-space: normal; /* menimpa td { white-space: nowrap } */
  padding: var(--space-4);
  background: var(--color-surface-muted);
}

.edit-panel {
  max-width: 720px;
  margin: 0 auto;
  padding: var(--space-4) var(--space-5);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

/* — A.7 Dialog & umpan balik (A-02, F-08, F-09, S-02) — */
dialog.modal {
  border: 0;
  border-radius: 10px;
  padding: 0;
  box-shadow: var(--shadow-modal);
}

dialog.modal::backdrop {
  background: rgb(15 23 42 / 0.45);
}

.field-error {
  color: var(--color-danger); /* 6,57:1 — pesan berupa teks, bukan hanya warna */
}

.spinner {
  width: 12px;
  height: 12px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* — A.8 Skeleton (S-01) — */
.skeleton-row {
  height: 40px;
  margin-bottom: var(--space-2);
  border-radius: 6px;
  background: var(--color-border);
  animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
  50% {
    opacity: 0.55;
  }
}

/* — A.9 Tabel responsif (R-01, R-02) — */
.table-scroll {
  overflow-x: auto;
  /* ruang untuk header sticky (atas) & kolom aksi sticky (kanan),
     agar elemen yang difokus tidak tertutup — WCAG 2.4.11 */
  scroll-padding: 48px 176px 48px 0;
}

.table-scroll table {
  border-collapse: separate; /* syarat position: sticky pada sel */
  border-spacing: 0;
}

.table-scroll th,
.table-scroll td {
  border-bottom: 1px solid var(--color-border);
}

.col-action {
  position: sticky;
  right: 0;
  background: var(--color-surface); /* wajib opak; samakan dengan warna baris hover */
  box-shadow: -8px 0 8px -8px rgb(15 23 42 / 0.25);
}

@media (max-width: 900px) {
  .col-updated {
    display: none;
  }
}

/* — A.10 Preferensi pengguna — */
@media (prefers-reduced-motion: reduce) {
  .spinner,
  .skeleton-row {
    animation: none;
  }

  .spinner {
    border-right-color: currentColor;
  }
}
```

Nilai `48px` dan `176px` pada `scroll-padding` adalah contoh. Sesuaikan dengan tinggi header sticky dan lebar kolom aksi yang sebenarnya.

---

## 12. Penjaga kontras untuk CI

Skrip ini mencegah regresi kontras: setiap pasangan warna penting diperiksa terhadap syarat WCAG, dan proses gagal bila ada yang melanggar. Simpan sebagai `scripts/check-contrast.mjs` dan jalankan di pipeline (misalnya `node scripts/check-contrast.mjs` sebelum build).

```js
// check-contrast.mjs — penjaga kontras untuk design token (WCAG 1.4.3 & 1.4.11).
// Jalankan di CI: `node scripts/check-contrast.mjs` → exit code 1 bila ada pasangan gagal.
const lin = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = (hex) => {
  const [r, g, b] = hex.match(/\w\w/g).map((h) => parseInt(h, 16));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [latar, teks, rasio minimum, keterangan] — teks 4.5, UI non-teks/fokus 3.0
const PAIRS = [
  ["#ffffff", "#5b6b7f", 4.5, "teks sekunder (--color-text-secondary) di permukaan"],
  ["#f8fafc", "#5b6b7f", 4.5, "teks sekunder di permukaan muted"],
  ["#ffffff", "#1667df", 3.0, "indikator fokus / aksen (non-teks)"],
  ["#ffffff", "#7c8794", 3.0, "batas kontrol input (1.4.11)"],
  ["#1667df", "#ffffff", 4.5, "teks tombol utama"],
  ["#0f56bd", "#ffffff", 4.5, "teks tombol utama (hover)"],
  ["#ffffff", "#b42318", 4.5, "teks pesan error per-field"],
];

let failed = 0;
for (const [bg, fg, min, label] of PAIRS) {
  const r = ratio(fg, bg);
  const ok = r >= min;
  if (!ok) failed += 1;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${r.toFixed(2).padStart(5)}:1  (min ${min.toFixed(1)})  ${label}  ${fg} di ${bg}`,
  );
}
process.exit(failed ? 1 : 0);
```

**Hasil eksekusi skrip di atas** (dijalankan saat dokumen ini disusun):

```text
PASS   5.45:1  (min 4.5)  teks sekunder (--color-text-secondary) di permukaan  #5b6b7f di #ffffff
PASS   5.21:1  (min 4.5)  teks sekunder di permukaan muted  #5b6b7f di #f8fafc
PASS   5.20:1  (min 3.0)  indikator fokus / aksen (non-teks)  #1667df di #ffffff
PASS   3.65:1  (min 3.0)  batas kontrol input (1.4.11)  #7c8794 di #ffffff
PASS   5.20:1  (min 4.5)  teks tombol utama  #ffffff di #1667df
PASS   6.80:1  (min 4.5)  teks tombol utama (hover)  #ffffff di #0f56bd
PASS   6.57:1  (min 4.5)  teks pesan error per-field  #b42318 di #ffffff
```

Tujuh dari tujuh pasangan lolos. Bila palet berubah, perbarui daftar `PAIRS` dengan nilai token yang baru.

---

## 13. Rencana verifikasi

### 13.1 Walkthrough keyboard (manual, setelah Gelombang 1 dan 2)

1. Mulai dari atas halaman, tekan `Tab` berulang: skip link → breadcrumb → tab kategori → filter → CTA → aksi baris. **Setiap** berhenti menampilkan ring fokus 2px.
2. Buka "Ubah" pada satu baris: fokus pindah ke field pertama. `Shift+Tab` bergerak masuk akal. Pilih "Batal": fokus kembali ke tombol "Ubah" pada baris tersebut.
3. Submit form dengan field kosong: fokus pindah ke field yang salah pertama, dan pesan error terlihat di bawahnya.
4. Pilih "Nonaktifkan": dialog terbuka dengan fokus pada "Batal". `Tab` dan `Shift+Tab` tidak pernah keluar dari dialog. `Escape` menutup dan fokus kembali ke tombol pemicu.
5. Simpan perubahan yang valid: pesan "Perubahan … tersimpan." muncul, dan fokus berada di tombol "Ubah" baris tersebut.

### 13.2 Zoom dan reflow (WCAG 1.4.10)

- Pada 200% zoom (setara lebar 640px pada layar 1280px), halaman tidak memiliki scroll horizontal; tabel boleh scroll di dalam region-nya sendiri.
- Pada 400% zoom, tidak ada teks yang terpotong dan ring fokus tetap utuh.

### 13.3 Alat otomatis

| Alat | Kapan | Target |
|---|---|---|
| axe DevTools (tab Issues/Accessibility) | Setiap gelombang | 0 pelanggaran pada kategori kontras, fokus, dan ARIA |
| `node scripts/check-contrast.mjs` | Setiap perubahan token (CI) | Semua `PASS`, exit code 0 |
| stylelint (§11.0) | Setiap commit (CI) | Tidak ada `outline: none` tanpa penanda |
| Pembaca layar (NVDA/VoiceOver), sekali per gelombang | Gelombang 2 dan 3 | Langkah 2–5 §13.1 terumumkan dengan benar |

---

## 14. Target scorecard

| # | Area | Kini | Target | Penggerak utama |
|---|---|---|---|---|
| 1 | Hierarki visual & fokus layar | 4 | 5 | CTA utama di baris judul (F-11) |
| 2 | Layout, grid, alignment, kepadatan | 3 | 5 | Baris ekspansi edit (F-01) |
| 3 | Tipografi & keterbacaan | 2 | 4 | Token font hidup, skala teks, lantai 12px (F-03, F-04) |
| 4 | Warna, kontras, aksen | 2 | 5 | Teks sekunder 5,45:1, satu palet (F-03, F-06) |
| 5 | Spacing, border, radius, elevation | 3 | 4 | Skala spasi dan token bayangan modal (T-01) |
| 6 | Konsistensi komponen & token | 2 | 5 | Breadcrumb, `AccessDenied`, satu palet (F-05, F-06) |
| 7 | Kualitas tabel, filter, form, navigasi | 4 | 5 | Edit selebar tabel, error per-field (F-01, F-08) |
| 8 | State: loading/empty/error/disabled/hover/focus | 4 | 5 | Skeleton, umpan balik edit, tombol sibuk (S-01, S-02, F-09) |
| 9 | Kejujuran data | 4 | 5 | Zona waktu WIB dan elemen `<time>` (F-10) |
| 10 | Interaksi & feedback | 3 | 5 | Pesan simpan dan pemulihan fokus (F-09, F-01) |
| 11 | Aksesibilitas WCAG 2.2 AA | 2 | 5 | Fokus, kontras, target 24px, dialog (F-02, F-03, A-01, A-02) |
| 12 | Responsive | 3 | 4 | Edit selebar tabel, kolom sticky (F-01, R-01, R-02) |
| 13 | Microcopy & kejelasan bahasa | 4 | 5 | Pesan error manusiawi (F-07) |
| 14 | Persepsi performa & kepercayaan | 3 | 4 | Skeleton dan transisi tab (S-01, S-03) |

Rata-rata skor bergerak dari **3,1** menjadi **4,7** bila seluruh gelombang selesai. Area 3, 5, dan 12 sengaja tidak ditargetkan 5: keterbatasannya bersifat pilihan desain (kepadatan tabel dan jumlah kolom), bukan cacat yang bisa diperbaiki tanpa mengubah struktur.

---

## 15. Risiko, asumsi, dan batasan

### Risiko yang perlu diwaspadai saat penerapan

| Risiko | Terkait | Mitigasi |
|---|---|---|
| Pergantian font mengubah metrik; tinggi baris atau pemenggalan kata berubah | F-04 | Periksa tabel di beberapa lebar setelah beralih; tetapkan `line-height` eksplisit |
| Mengarahkan `--muted` ke warna lebih gelap ikut menggelapkan garis pembatas | F-03, F-06 | Inventarisasi pemakaian per properti lebih dulu (perintah F-06) |
| `border-collapse: separate` mengubah tampilan garis tabel | R-02 | Gambar ulang garis dengan `border-bottom` pada sel; uji visual |
| Kolom sticky menutupi sel yang sedang difokus | R-02 | `scroll-padding` pada pembengkus scroll (§11 A.9) |
| Menyembunyikan kolom "Diperbarui" menghilangkan informasi di layar sempit | R-01 | Informasi tetap tersedia di layar lebih lebar; bila dianggap penting, sediakan di tampilan detail |
| `<dialog>` tidak didukung browser lama | A-02 | Didukung semua browser modern (Chrome 37+, Firefox 98+, Safari 15.4+); untuk Safari lebih lama gunakan polyfill `dialog-polyfill` |

### Asumsi yang diambil dari audit

- Komponen `AccessDenied` menerima properti `title` dan `message` (dipakai di halaman Work Request).
- Kelas utilitas `sr-only` sudah tersedia di stylesheet global.
- Nama kelas `.filter-field`, `.asset-toolbar`, `.tabs`, `.table-action`, dan `.form-field` mengikuti sebutan di audit.
- Retry pemuatan data dapat dilakukan melalui `router.refresh()` atau aksi setara.

### Batasan

- Saya tidak membaca source code modul Master Data secara langsung. Semua rujukan `file:baris` berasal dari audit Anda. Sebelum menerapkan, cocokkan nama variabel, props, dan struktur komponen dengan kode yang sebenarnya.
- Blok kode sudah diperiksa sintaksnya, tetapi belum dijalankan di dalam aplikasi. Uji perilaku (fokus, pengumuman pembaca layar, tata letak) dengan rencana verifikasi di §13.
- Estimasi waktu bersifat indikatif untuk satu front-end engineer yang sudah mengenal kodebase.
