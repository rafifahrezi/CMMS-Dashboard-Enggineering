# Rencana Implementasi: Perbaikan Loop Redirect Auth (`ERR_TOO_MANY_REDIRECTS`)

Engineer.PU — Next.js 16 (App Router), React 19, Prisma 7.

**Status verifikasi:** saya belum membuka repo. Semua fakta tentang kode (`proxy.ts:21-23`, `page-guard.ts:8`, `session.ts:27-31`, `cookies.ts:17-20`, nilai `.env`) berasal dari diagnosis Anda. Langkah 0 mereproduksi bug dulu, supaya diagnosis terbukti sebelum kode diubah. Potongan kode di bawah menggunakan nama dari diagnosis Anda (`getAuthContext`, `requirePageAuth`, `hasSessionCookie`) dan harus disesuaikan dengan kode sebenarnya.

---

## 1. Hasil evaluasi diagnosis dan saran

**Diagnosis: benar.** Dua penjaga memakai definisi "sudah login" yang berbeda. Proxy: cookie ada. Halaman: sesi valid di DB. Setiap sesi kedaluwarsa menimbulkan ping-pong `/` ↔ `/login`. Itu juga menjelaskan kasus MFA (sesi pending berstatus `mfaVerifiedAt = null` tetapi cookie-nya ada).

**Saran dan penilaian saya:**

| Saran | Penilaian |
|---|---|
| Hapus redirect `/login → /` yang hanya berdasar cookie di `proxy.ts` | **Setuju. Ini perbaikan utamanya.** Tapi tidak cukup sendirian (bagian 2). |
| "atau validasi session dulu sebelum redirect" **di proxy** | **Tidak saya sarankan.** Proxy sebaiknya hanya pemeriksaan optimistik (cookie ada atau tidak). Query DB di proxy berjalan pada setiap request, termasuk aset dan prefetch, dan dokumentasi Next menyarankan validasi sesi yang sesungguhnya dilakukan di lapisan akses data atau di halaman (periksa dokumentasi versi Anda). Validasi yang sama persis sudah ada di `getAuthContext()`. Pindahkan keputusan "sudah login, tinggalkan `/login`" ke halaman `/login` yang memakai fungsi itu. |
| "Bersihkan cookie invalid saat `getAuthContext()` gagal lewat route/action" | **Setuju arahnya, tapi jangan di `getAuthContext()`.** Server Component dan layout tidak boleh menulis atau menghapus cookie (Next melempar error). Harus lewat Route Handler atau Server Action. Cara yang aman ada di langkah 4. |
| Biarkan `/login` tampil | **Setuju**, dengan pengganti: pengguna yang benar-benar login tetap diarahkan keluar dari `/login`, tapi setelah validasi penuh. |

**Hal yang belum ada di diagnosis (dan memengaruhi perbaikan):**

1. **Invarian anti-loop tidak dijaga.** Tanpa aturan tertulis, loop serupa bisa muncul lagi dari alasan lain (mis. izin kurang, wajib ganti password). Aturannya ada di bagian 2.
2. **`next` hilang saat sesi habis.** Proxy hanya menambahkan `?next=` bila cookie tidak ada. Pengguna yang sesinya kedaluwarsa di `/work-order/12` kembali ke `/` setelah login ulang.
3. **"Ingat saya" tidak berfungsi.** Cookie 30 hari, tapi sesi server mati setelah idle 30 menit. Itu keputusan produk, bukan bug loop (bagian 5).
4. **Sesi MFA pending memakai cookie yang sama** dengan sesi penuh. Setelah perbaikan 1–2, ini tidak lagi menyebabkan loop, tetapi tetap keadaan setengah-login yang harus ditolak di semua penjaga. Memisahkannya adalah opsi, bukan bagian perbaikan ini.
5. **Login ulang tidak mencabut sesi lama** milik cookie yang masuk. Baris sesi yatim menumpuk. Perbaikan satu baris di handler login (langkah 5).
6. **Tidak ada tes yang menangkap bug ini.** Loop hanya terlihat dari rantai redirect antara proxy dan halaman, jadi tes unit tidak cukup (bagian 6).

---

## 2. Prinsip dan invarian

1. **Cookie bukan bukti login.** Cookie hanya tanda "mungkin ada sesi". Server yang memutuskan. Cookie basi adalah keadaan normal (cookie sesi bertahan selama peramban terbuka, "ingat saya" 30 hari), jadi harus ditangani dengan baik, bukan dicegah.
2. **Proxy hanya optimistik.** Satu-satunya tugasnya: tidak ada cookie di jalur terlindungi → `/login?next=...`. Proxy **tidak pernah** mengarahkan pengguna menjauh dari `/login`.
3. **Satu fungsi memutuskan "sudah login":** `getAuthContext()` (sesi aktif, belum idle, belum absolut, MFA selesai, pengguna aktif). Halaman `/login` dan semua penjaga halaman memakai fungsi yang sama, dibungkus `cache()` agar divalidasi sekali per request.
4. **Invarian anti-loop** (ditegakkan di kode dan tes):
   - `/login` mengarahkan keluar **hanya jika** `getAuthContext()` tidak null.
   - Penjaga halaman mengarahkan ke `/login` **hanya jika** `getAuthContext()` null.
   - Alasan penolakan lain (izin kurang, wajib ganti password) **tidak pernah** mengarah ke `/login`. Izin kurang → halaman 403. Wajib ganti password → `/profile/password`, yang diizinkan lewat opsi `allowPasswordChange`.
   - Dengan tiga aturan itu, ping-pong secara struktural mustahil, karena kedua sisi memakai predikat yang sama.
5. **Membaca dan menulis cookie dipisah.** `getAuthContext()` murni membaca. Menghapus cookie hanya di Route Handler atau Server Action.
6. **API tidak mengalihkan.** Request ke `/api/**` dengan sesi tidak valid dibalas `401` JSON, bukan redirect.
7. **Redirect auth selalu sementara** (307 atau 303). Tidak pernah `permanent: true` (301/308 disimpan peramban).

### Hasil yang diharapkan per keadaan

| Keadaan cookie | `/login` | Halaman terlindungi (`/`) | `/api/**` terlindungi |
|---|---|---|---|
| Tidak ada | 200 (form) | → `/login?next=...` → 200 | 401 |
| Sampah (tidak ada di DB) | 200 | → hapus cookie → `/login?reason=expired` → 200 | 401 |
| Kedaluwarsa (idle atau absolut) | 200 | sama dengan di atas | 401 |
| Dicabut (sesi dihapus) | 200 | sama dengan di atas | 401 |
| MFA pending (`mfaVerifiedAt` kosong) | 200 | hapus cookie → `/login` → 200 | 401 |
| Valid | → `/` (atau `next` yang aman) | 200 | 200 |
| Valid + wajib ganti password | → tujuan, lalu `/profile/password` | → `/profile/password` → 200 | 403 `PASSWORD_CHANGE_REQUIRED` |

Setiap baris maksimal **3 redirect** sebelum berhenti di status 200 (atau 401/403 untuk API).

---

## 3. Langkah 0: reproduksi (hanya baca dan eksperimen di database dev)

1. Login di lokal. Salin nilai cookie sesi dari DevTools.
2. Matikan sesi tanpa menghapus cookie: di **database dev**, set `expires_at` baris sesi itu ke masa lalu (atau set `SESSION_IDLE_TIMEOUT_MINUTES=1` di `.env.local` dev lalu tunggu semenit).
3. Reproduksi di terminal:
   ```bash
   curl -sS -o /dev/null -w "%{http_code} %{redirect_url}\n" -H "Cookie: <nama>=<nilai>" http://localhost:3000/
   curl -sS -o /dev/null -w "%{http_code} %{redirect_url}\n" -H "Cookie: <nama>=<nilai>" http://localhost:3000/login
   ```
   Harapan sebelum perbaikan: `/` → 307 `/login`, `/login` → 307 `/`. Itu loop.
4. Baca juga: `matcher` di `proxy.ts` (apakah `/api`, `_next`, aset statis dikecualikan), daftar jalur publik, isi `lib/auth/cookies.ts` (atribut cookie), definisi `resolveAuthContextFromToken`, dan semua pemanggil `redirect("/login")` (`grep -rn 'redirect("/login' app lib`).
5. Laporkan temuan. Jika reproduksi tidak sesuai diagnosis, berhenti dan laporkan.

---

## 4. Perubahan

### Langkah 1 — `proxy.ts`: hapus redirect berbasis cookie

Hapus blok `if (hasSessionCookie && pathname === "/login") { ... }` dan jangan menggantinya. Sisakan hanya penjaga optimistik, dengan `next` yang dibawa ke tujuan:

```ts
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const hasSessionCookie = request.cookies.has(SESSION_COOKIE)
  const isPublic = PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(p + "/"))

  if (!hasSessionCookie && !isPublic) {
    const url = new URL("/login", request.url)
    url.searchParams.set("next", pathname + search)
    return NextResponse.redirect(url)
  }

  // teruskan jalur asal agar penjaga halaman bisa membawa `next` saat sesi sudah basi
  const headers = new Headers(request.headers)
  headers.set("x-next", pathname + search)
  return NextResponse.next({ request: { headers } })
}
```

- `PUBLIC_PATHS` harus memuat `/login` dan jalur auth publik (`/api/auth/login`, `/api/auth/expired`, MFA). Pakai daftar yang sudah ada di berkas.
- Jangan ubah `matcher` kecuali ternyata `/api/**` atau aset statis ikut terkena (langkah 0.4). Jika terkena, perbaiki karena API tidak boleh dialihkan.

### Langkah 2 — `app/login/page.tsx`: pindahkan keputusan "sudah login" ke sini

```tsx
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reason?: string }> }) {
  const { next, reason } = await searchParams
  const ctx = await getAuthContext()                 // validasi penuh, sama dengan penjaga halaman
  if (ctx) redirect(safeNext(next) ?? "/")           // hanya pengguna yang benar-benar login
  return <LoginForm reason={reason} next={safeNext(next)} />
}
```

- `safeNext(v)`: kembalikan `v` hanya jika diawali `/`, tidak diawali `//`, tidak memuat `\`, dan bukan `/login`. Selain itu `null`. Jika `lib/auth/safe-next.ts` sudah ada (dari rencana Asset), pakai; jika belum, buat file itu. Pengecekan `/login` mencegah `?next=/login` memantul.
- `getAuthContext` memuat `mfaVerifiedAt`, jadi sesi MFA pending bukan "sudah login" dan form tampil.
- `reason=expired` menampilkan pesan "Sesi Anda berakhir, silakan masuk lagi". Teks lain tidak boleh berasal dari query.

### Langkah 3 — `lib/auth/page-guard.ts`: bawa `next`, arahkan lewat jalur pembersih

```ts
export async function requirePageAuth() {
  const ctx = await getAuthContext()
  if (!ctx) {
    const next = (await headers()).get("x-next") ?? "/"
    redirect(`/api/auth/expired?next=${encodeURIComponent(next)}`)
  }
  return ctx
}
```

- Hanya `ctx == null` yang ke `/login` (lewat langkah 4). Alasan lain tidak ke `/login` (invarian 4).
- Jika `x-next` tidak ada, nilai cadangannya `/`.

### Langkah 4 — Route Handler pembersih (`app/api/auth/expired/route.ts`)

```ts
export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value
  const next = safeNext(req.nextUrl.searchParams.get("next"))

  if (token && (await resolveAuthContextFromToken(token))) {
    // sesi ternyata valid (mis. balapan waktu): jangan hapus apa pun
    return NextResponse.redirect(new URL(next ?? "/", req.url))
  }

  const to = new URL("/login", req.url)
  to.searchParams.set("reason", "expired")
  if (next) to.searchParams.set("next", next)
  const res = NextResponse.redirect(to)
  clearSessionCookie(res)                              // helper baru di lib/auth/cookies.ts
  return res
}
```

- `clearSessionCookie(res)` memakai **pembuat atribut cookie yang sama** dengan saat menulis (nama, `path`, `domain`, `secure`, `sameSite`) dan `maxAge: 0`. Cookie hanya terhapus bila atributnya identik.
- **Aman terhadap CSRF-logout:** rute ini hanya menghapus cookie yang memang tidak valid. Sesi valid tidak disentuh, jadi halaman web lain tidak bisa memaksa logout lewat `<img src>`.
- Tidak berulang: setelah ini cookie hilang, `/login` tampil, dan proxy tidak mengarahkan apa pun dari `/login`.
- Rute ini publik di proxy (cookie sampah harus bisa sampai ke sini) dan hanya menerima `GET`.
- Rute ini sengaja bukan Server Component: hanya Route Handler yang boleh menulis cookie di sini.

### Langkah 5 — Higiene login (satu baris, bagian dari perbaikan ini)

Di handler `POST /api/auth/login`, sebelum membuat sesi baru: jika request membawa cookie sesi, hapus baris sesi yang cocok dengan hash tokennya. Ini menutup kasus "refresh `/login` saat MFA pending lalu login ulang" tanpa menyisakan sesi pending yatim. Jangan mengubah alur MFA lainnya.

### Langkah 6 — Log alasan (opsional, satu baris)

Di rute `expired`, catat satu baris log server `auth.redirect reason=expired|invalid|mfa_pending` (tanpa token). Berguna bila loop atau keluhan serupa muncul lagi.

---

## 5. Keputusan produk (bukan bagian perbaikan loop, butuh persetujuan)

**"Ingat saya" saat ini tidak berfungsi:** cookie 30 hari, tetapi sesi server mati setelah idle 30 menit (dan absolut 8 jam).

| Opsi | Efek | Perubahan |
|---|---|---|
| A. Selaraskan | "Ingat saya" = idle 7 hari, absolut 30 hari, `maxAge` cookie = absolut | Dua variabel env baru + logika durasi di `session.ts` dan `cookies.ts` |
| B. Hapus fitur | Hanya cookie sesi, tanpa kotak centang | Hapus opsi di form, API, dan cookie |
| C. Biarkan | Perilaku sekarang. Tidak ada loop lagi, tetapi pengguna "diingat" hanya selama 30 menit | Tidak ada |

Rekomendasi: **B** kalau tidak ada yang membutuhkannya (paling sedikit kode), **A** kalau dibutuhkan. Aturan umum: durasi cookie harus sama dengan atau lebih pendek dari batas absolut sesi, dan server tetap yang berwenang. Agen **tidak boleh** mengubah nilai `.env` atau durasi sesi tanpa keputusan ini.

---

## 6. Pengujian

Tes loop ini harus berupa tes **rantai redirect HTTP** terhadap server yang berjalan (database test), karena bug-nya hanya muncul dari interaksi proxy dan halaman. Pakai runner dan `fetch` yang sudah ada (`redirect: "manual"`). Jangan menambah paket (mis. Playwright) kecuali sudah ada.

Helper uji: `follow(url, cookie, max = 5)` mengikuti `Location` secara manual, mengembalikan daftar hop dan status akhir, dan **gagal dengan mencetak rantainya** jika melebihi `max`.

1. **Regresi bug asli:** sesi kedaluwarsa (idle) lalu `GET /` dengan cookie → berakhir di `/login` dengan status 200 dalam ≤ 3 hop. (Tes ini harus gagal sebelum langkah 1 dan lulus sesudahnya. Catat keduanya.)
2. Sesi kedaluwarsa karena absolut, sesi dicabut, cookie sampah: hasil sama dengan nomor 1, dan hop `expired` mengirim `Set-Cookie` yang menghapus cookie.
3. Sesi MFA pending: `GET /login` → 200 (tanpa redirect). `GET /` → bersih → `/login` 200.
4. Sesi valid: `GET /login` → 307 `/`. `GET /` → 200. Dengan `?next=/work-order` → `/work-order`.
5. Sesi valid + `?next=//evil.com`, `?next=https://evil.com`, `?next=/\evil`, `?next=/login` → `/`.
6. Tanpa cookie: `GET /work-order/12?x=1` → `/login?next=%2Fwork-order%2F12%3Fx%3D1` → 200. Setelah login (alur uji), mendarat di `/work-order/12?x=1`.
7. Sesi kedaluwarsa di `/work-order/12`: rantai membawa `next` dan kembali ke sana setelah login ulang.
8. `GET /api/auth/expired` dengan **sesi valid** → tidak menghapus cookie (tidak ada `Set-Cookie` penghapus). Tanpa `next` → ke `/`.
9. API dengan cookie kedaluwarsa: `GET /api/auth/me` → 401 JSON, tanpa redirect.
10. Wajib ganti password: `GET /` → `/profile/password` → 200 (tanpa loop). Penjaga izin kurang → halaman 403, bukan `/login`.
11. Login ulang dengan cookie pending MFA lama: baris sesi lama terhapus.
12. Pemeriksaan statis di tes: `lib/auth/page-guard.ts` dan `getAuthContext` tidak memanggil `cookies().set/delete` (`grep`).

---

## 7. Definition of Done

- [ ] Reproduksi langkah 0 terbukti sebelum perubahan, dan tes 1 gagal sebelum dan lulus sesudah.
- [ ] Semua 12 tes hijau, ditambah `tsc --noEmit`, lint, dan `build`.
- [ ] `grep -n "pathname === \"/login\"" proxy.ts` tidak menemukan redirect berbasis cookie.
- [ ] `grep -rn 'redirect("/login' app lib` hanya menemukan jalur yang dijaga oleh `getAuthContext() == null` (atau rute `expired`).
- [ ] `grep -rn "permanent: *true" app lib proxy.ts` kosong untuk jalur auth.
- [ ] Diuji manual di peramban nyata: sesi dibuat, di-expire di DB dev, halaman dimuat ulang → tiba di `/login` dengan pesan sesi berakhir, tanpa `ERR_TOO_MANY_REDIRECTS`.

---

## 8. Kontrak Agent

### Target State

- Tidak ada keadaan cookie pada tabel bagian 2 yang menghasilkan lebih dari 3 redirect atau berakhir selain 200 (halaman) atau 401/403 (API).
- `proxy.ts` hanya menjaga jalur terlindungi secara optimistik, tidak mengalihkan dari `/login`, dan meneruskan `x-next`.
- `/login` mengalihkan hanya setelah `getAuthContext()` valid. `safeNext` melindungi dari open redirect.
- Cookie sesi basi, sampah, atau MFA pending dihapus lewat Route Handler `GET /api/auth/expired`, tanpa menghapus sesi valid.
- Pengguna kembali ke halaman asal (`next`) setelah login ulang.
- Handler login mencabut sesi milik cookie yang masuk.
- 12 tes lulus, tidak ada paket baru, tidak ada perubahan skema, `.env`, atau durasi sesi.

### Allowed Actions

- Membaca seluruh repo, dan menjalankan perintah reproduksi langkah 0 terhadap server lokal.
- Mengubah `proxy.ts`, `lib/auth/page-guard.ts`, `app/login/page.tsx`, `lib/auth/cookies.ts` (menambah `clearSessionCookie`), handler `POST /api/auth/login` (hanya langkah 5).
- Membuat `app/api/auth/expired/route.ts`, `lib/auth/safe-next.ts` (bila belum ada), dan file test.
- Mengubah baris sesi di **database dev atau test** untuk mensimulasikan kedaluwarsa.
- Menjalankan server dev/test, `tsc --noEmit`, lint, test, dan `build`.
- Menjalankan `npm install` / `npm ci` untuk paket yang **sudah tercantum di `package.json`**.

### Forbidden Actions

- Menginstal paket apa pun.
- Memindahkan validasi sesi ke `proxy.ts`, atau menambah query database di proxy.
- Memanggil `cookies().set/delete` di `getAuthContext()`, penjaga halaman, layout, atau Server Component.
- Membuat rute `GET` yang menghapus cookie **tanpa** memeriksa bahwa sesinya tidak valid, atau yang mencabut sesi valid.
- Mematikan, melonggarkan, atau melewati penjaga demi menghentikan loop. Menambah pengecualian per jalur.
- Mengalihkan ke `/login` karena alasan selain `ctx == null`.
- Memakai `permanent: true`, status 301, atau 308 untuk redirect auth.
- Mengubah nilai `.env`, durasi sesi, atau perilaku "ingat saya" tanpa keputusan bagian 5.
- Mengubah skema DB, alur MFA, hashing, atau model sesi.
- Menerima `next` tanpa `safeNext`, atau membangun pesan di halaman dari nilai query selain `reason` yang sudah dipetakan.
- Mengubah `matcher` proxy tanpa temuan langkah 0.4 yang membenarkannya.
- Menghapus atau mengubah sesi pengguna nyata di database selain dev/test.
- Memakai `any`, `@ts-ignore`, `@ts-expect-error`, atau mematikan aturan lint untuk meloloskan build atau test.
- Melonggarkan atau menghapus test agar lulus.
- Mencetak atau menyalin nilai cookie sesi atau isi `.env` ke log, output, atau commit.
- Melakukan `git push`, commit langsung ke `main`, atau `--no-verify`.

---

## 9. Yang sengaja dilewati

- Memisahkan cookie MFA pending dari cookie sesi (lebih bersih, tapi refactor yang lebih besar dan bukan penyebab loop setelah langkah 1–2).
- Pembersihan berkala baris sesi kedaluwarsa (tidak ada infrastruktur job). Cukup pembersihan oportunistik di login bila diperlukan.
- Memperbarui `idleExpiresAt` hanya jika lebih dari satu menit sejak pembaruan terakhir (optimasi tulis DB, bila halaman dimuat sangat sering).
- Mengganti 307 dengan status lain. Status 307 bukan masalah.
- Mengubah "ingat saya" (bagian 5, menunggu keputusan).

## 10. Risiko

- **Diagnosis belum diverifikasi di repo.** Jika langkah 0 menunjukkan penyebab lain (mis. `matcher` proxy ikut mengalihkan `/api`), rencana ini harus disesuaikan.
- **Nama simbol (`getAuthContext`, `requirePageAuth`, `SESSION_COOKIE`) berasal dari diagnosis.** Potongan kode adalah ilustrasi, bukan salin-tempel.
- **`x-next` mengandalkan header yang diteruskan proxy.** Jika halaman diakses lewat jalur yang tidak melewati proxy (jarang), `next` kembali ke `/`.
- **Cookie yang hanya sesi (tanpa "ingat saya") bisa bertahan lama** bila peramban memulihkan tab. Itu sebabnya server tetap yang berwenang dan cookie basi dianggap normal.
- **Rencana Asset, WR, dan lainnya mengasumsikan `requireUser()` untuk API.** Perubahan ini hanya menyentuh jalur halaman. Penjaga API tetap harus mengembalikan 401, bukan redirect.
- **Repo ternyata punya MFA dan "ingat saya"**, yang tidak ada di rencana User Management saya. Jika rencana itu dikerjakan agen, bagian sesi dan login harus disesuaikan dengan kode yang sudah ada.
