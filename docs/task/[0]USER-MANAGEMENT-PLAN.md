# Rencana Implementasi: User Management (`/users`) — Engineer.PU

Fitur 8 dari `SCOPE-PER-FITUR.md`. Stack: Next.js 16 (App Router), React 19, Prisma 7, PostgreSQL.

**Asumsi:** belum ada auth (ERD catatan 6). Repo belum diperiksa, jadi cek dulu apakah `zod` dan test runner sudah terpasang. Kalau sudah, pakai yang ada.

---

## 1. Perubahan terhadap SCOPE-PER-FITUR.md

| Di dokumen | Keputusan | Alasan |
|---|---|---|
| Tabel `roles` + `role_permissions` | **Dihapus.** Pakai enum `Role` + peta izin di kode (`lib/permissions.ts`) | 5 role tetap, matriks sudah jelas. Tabel permission baru berguna kalau role bisa dibuat sendiri. |
| `user_families` | **Ditunda** | "Tim = gedung + family" masih asumsi. Gedung saja cukup untuk scope. |
| Aktif/nonaktif | Enum `UserStatus`: `PENDING / ACTIVE / INACTIVE` | `PENDING` menjawab "Chief usul user baru" tanpa tabel tambahan. |
| Log login dan audit log | **Satu tabel** `audit_logs` | Keduanya peristiwa append-only. |
| `user_buildings` untuk Chief/Admin | Tidak ada baris. "All" diturunkan dari role | Kalau diisi semua gedung, gedung baru akan terlewat. |
| (Baru) tabel `sessions` | Ditambahkan | Nonaktifkan user harus langsung memutus akses. JWT stateless tidak menjamin itu. |
| (Baru) aturan admin terakhir | Admin aktif terakhir tidak boleh dinonaktifkan atau diturunkan | Aturan "tidak boleh diri sendiri" tidak cukup: dua admin bisa saling mematikan. |
| (Baru) DELETE user | **Tidak ada.** `DELETE /api/users/:id` selalu 405 | Histori WO harus utuh. |

---

## 2. Skema Prisma

Gaya mengikuti model yang sudah ada: id `Int`, kolom snake_case lewat `@map`.

```prisma
enum Role       { ADMIN CHIEF BUILDING_MANAGER SUPERVISOR PETUGAS }
enum UserStatus { PENDING ACTIVE INACTIVE }

model User {
  id                 Int        @id @default(autoincrement())
  email              String     @unique               // simpan lowercase
  name               String
  passwordHash       String?    @map("password_hash") // null selama PENDING
  role               Role
  status             UserStatus @default(PENDING)
  mustChangePassword Boolean    @default(true) @map("must_change_password")
  failedAttempts     Int        @default(0)    @map("failed_attempts")
  lockedUntil        DateTime?  @map("locked_until")
  lastLoginAt        DateTime?  @map("last_login_at")
  createdById        Int?       @map("created_by_id")
  createdAt          DateTime   @default(now()) @map("created_at")
  updatedAt          DateTime   @updatedAt      @map("updated_at")

  buildings UserBuilding[]
  sessions  Session[]
  @@index([role, status])
  @@map("users")
}

model UserBuilding {
  userId     Int @map("user_id")
  buildingId Int @map("building_id")
  user     User     @relation(fields: [userId],     references: [id], onDelete: Restrict)
  building Building @relation(fields: [buildingId], references: [id], onDelete: Restrict)
  @@id([userId, buildingId])
  @@index([buildingId])
  @@map("user_buildings")
}

model Session {
  id        Int      @id @default(autoincrement())
  userId    Int      @map("user_id")
  tokenHash String   @unique @map("token_hash")   // SHA-256 dari token cookie
  expiresAt DateTime @map("expires_at")
  createdAt DateTime @default(now()) @map("created_at")
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
  @@map("sessions")
}

model AuditLog {
  id         Int      @id @default(autoincrement())
  actorId    Int?     @map("actor_id")      // null untuk login gagal
  action     String                         // USER_CREATE, ROLE_CHANGE, SCOPE_CHANGE, LOGIN_OK, LOGIN_FAIL, ...
  entityType String   @map("entity_type")
  entityId   Int?     @map("entity_id")
  before     Json?
  after      Json?                          // JANGAN pernah isi password/hash
  ip         String?
  userAgent  String?  @map("user_agent")
  createdAt  DateTime @default(now()) @map("created_at")
  @@index([entityType, entityId])
  @@index([actorId, createdAt])
  @@index([createdAt])
  @@map("audit_logs")
}
```

Catatan skema:

- Tidak ada `DELETE` untuk user. FK dari modul WO ke `users.id` nanti memakai RESTRICT.
- `audit_logs` hanya di-`INSERT`. Opsional: cabut hak `UPDATE/DELETE` dari role DB aplikasi.
- `sessions` ikut terhapus bila user dihapus (CASCADE), tapi user tidak pernah dihapus. CASCADE ini hanya untuk kebersihan.

---

## 3. Arsitektur: tiga lapis, semua aturan di satu tempat

```
lib/auth/session.ts        buat/baca/hapus sesi (cookie opaque, httpOnly, secure, sameSite=lax)
lib/auth/dal.ts            requireUser(), can(user, action), scopeWhere(user)
lib/permissions.ts         peta Role -> aksi (matriks di SCOPE jadi kode)
lib/users/service.ts       SEMUA aturan bisnis + audit, di dalam $transaction
lib/users/schemas.ts       skema zod untuk semua input
app/api/auth/**/route.ts   Route Handler tipis: login, logout, me, password
app/api/users/**/route.ts  Route Handler tipis: parse zod -> requireUser -> service
app/api/audit-logs/route.ts
app/users/...              UI (Server Component membaca lewat service)
proxy.ts                   hanya redirect UX ke /login
```

Pembagian tugas:

- **Route Handler** hanya: parse input, panggil `requireUser()`, panggil service, petakan error ke HTTP status.
- **Service** memegang semua aturan bisnis, cek izin, dan tulis audit.
- **UI** boleh memanggil service langsung dari Server Component untuk membaca. Mutasi lewat route di bagian 5.
- Kalau lebih suka Server Actions untuk UI, buat `app/users/actions.ts` yang memanggil service yang sama. Aturan dan cek izin tidak boleh diduplikasi.

### 3.1 Instruksi spesifik per file

**`lib/permissions.ts`**

- WAJIB mengekspor `type Action` (union string, mis. `"user:list" | "user:create" | "user:propose" | "user:update" | "user:deactivate" | "user:reset-password" | "audit:read"`).
- WAJIB mengekspor `PERMISSIONS: Record<Role, readonly Action[]>` sebagai satu-satunya sumber matriks izin.
- WAJIB mengekspor `ALL_SCOPE_ROLES = ["ADMIN", "CHIEF"]`.
- DILARANG membaca database. File ini murni data.
- Matriks:
  - `ADMIN`: semua aksi.
  - `CHIEF`: `user:list`, `user:propose`.
  - `BUILDING_MANAGER`: `user:list`.
  - `SUPERVISOR`, `PETUGAS`: tidak ada aksi user. Hanya `/api/me`.

**`lib/auth/session.ts`**

- WAJIB `createSession(userId, meta)`: token = `crypto.randomBytes(32)` base64url, simpan **SHA-256**-nya di `sessions.token_hash`, jangan simpan token mentah.
- Cookie bernama `__Host-session`: `httpOnly`, `secure`, `sameSite: "lax"`, `path: "/"`, tanpa `domain`.
- WAJIB token baru di setiap login. DILARANG memakai ulang token lama.
- Kedaluwarsa: absolut 7 hari (`expiresAt`), idle 8 jam. Perpanjang `expiresAt` idle hanya bila sisa < 1 jam, supaya tidak menulis ke DB di tiap request.
- WAJIB `destroySession()` dan `destroyAllSessions(userId)`.
- Cookie `secure` boleh dimatikan hanya saat `NODE_ENV !== "production"`. Awalan `__Host-` mensyaratkan `secure`, jadi di dev pakai nama `session`.

**`lib/auth/dal.ts`**

- WAJIB `requireUser()` dibungkus `cache()` React. Satu query: `session` join `user`, tolak jika `status !== ACTIVE` atau `expiresAt < now()`. Lempar `AuthError(401)`.
- Jika `mustChangePassword` true, `requireUser()` melempar `AuthError(403, "PASSWORD_CHANGE_REQUIRED")`, kecuali dipanggil dengan opsi `{ allowPasswordChange: true }` (hanya dipakai di `/api/auth/change-password`, `/api/auth/me`, dan `/api/auth/logout`).
- WAJIB `can(user, action): boolean` yang membaca `PERMISSIONS`.
- WAJIB `scopeWhere(user): Prisma.UserWhereInput`. Admin/Chief: `{}`. Building Manager: `{ buildings: { some: { buildingId: { in: ids } } } }`. Role lain: `{ id: user.id }`.
- WAJIB `buildingIds(user)` yang mengambil gedung user. Hasilnya dipakai ulang oleh modul lain (aset, WO) nanti.
- DILARANG mengambil keputusan scope dari data yang dikirim klien.

**`lib/users/service.ts`**

- Setiap fungsi mutasi WAJIB menerima `actor` sebagai argumen pertama dan memanggil `assertCan(actor, action)` di baris pertama.
- Setiap fungsi mutasi WAJIB berjalan di `prisma.$transaction`, dan menulis `audit_logs` **di transaksi yang sama**. Audit gagal berarti perubahan batal.
- Fungsi yang bisa menurunkan jumlah Admin aktif (`updateAccess`, `setStatus`) WAJIB memakai `isolationLevel: "Serializable"`. Tangkap error serialisasi (`P2034`) dan coba ulang 1 kali, lalu 409.
- WAJIB aturan berikut, ditegakkan di sini dan bukan di route atau UI:
  1. `actor.id === target.id` pada ubah role atau status → `ForbiddenError`.
  2. Setelah perubahan, jumlah Admin ACTIVE harus ≥ 1.
  3. Role `SUPERVISOR`, `PETUGAS`, `BUILDING_MANAGER` wajib ≥ 1 gedung (saat buat, ganti role, dan cabut gedung).
  4. Role `ADMIN` atau `CHIEF` → hapus semua baris `user_buildings` target.
  5. Chief hanya boleh membuat user dengan status `PENDING`. Chief tidak boleh mengubah user yang sudah ada.
  6. Hanya `ADMIN` yang boleh membuat atau mengubah user ke role `ADMIN`.
  7. Status hanya boleh bergerak: `PENDING → ACTIVE`, `ACTIVE ↔ INACTIVE`. `INACTIVE → PENDING` ditolak.
- Nonaktifkan WAJIB memanggil `destroyAllSessions(target.id)` di transaksi yang sama.
- Reset password WAJIB: buat password sementara 16 karakter dari `crypto.randomBytes`, hash, set `mustChangePassword = true`, hapus semua sesi target, kembalikan password mentah **hanya di return value fungsi itu**.
- Password mentah DILARANG masuk `audit_logs`, log aplikasi, atau error message.
- Query baca WAJIB memakai `scopeWhere(actor)`. Target di luar scope → `NotFoundError` (bukan 403, agar ID tidak bisa ditebak).
- Email WAJIB di-lowercase dan di-trim sebelum disimpan atau dicari.

**`lib/users/schemas.ts`**

- Satu skema zod per endpoint. Gunakan `.strict()` agar field tak dikenal ditolak.
- `email`: `.email().max(254)`. `name`: `.trim().min(1).max(100)`. `password`: `.min(12).max(128)`.
- `buildingIds`: array integer unik, `max(50)`. `role`: `z.nativeEnum(Role)`.
- List query: `pageSize` default 20, **maksimum 100**. `q` maksimum 100 karakter.

**`app/api/**/route.ts`**

- Setiap file hanya mengekspor method yang sah (`GET`, `POST`, `PATCH`, `PUT`, `DELETE`). Method lain otomatis 405.
- Pola wajib: `parse zod → requireUser() → service() → Response.json()`. Tanpa logika bisnis.
- Satu helper `handle(fn)` di `lib/api.ts` memetakan `AuthError`→401/403, `NotFoundError`→404, `ConflictError`→409, `ZodError`→422, lainnya→500 dengan pesan generik. Jangan bocorkan stack trace atau pesan Prisma.
- Semua route mutasi memeriksa header `Origin` sama dengan host (perlindungan CSRF, karena cookie `lax` tidak cukup untuk POST lintas situs di semua kasus).
- DILARANG mengembalikan `passwordHash`, `tokenHash`, `failedAttempts`, `lockedUntil` ke klien. Gunakan satu `select` DTO bersama.

**`proxy.ts`**

- Hanya redirect ke `/login` jika cookie sesi tidak ada. Tidak memvalidasi sesi dan tidak memeriksa role.
- Jangan anggap ini lapisan keamanan. Keamanan ada di `requireUser()`.

**UI (`app/users/**`)**

- Sembunyikan tombol berdasarkan `can(user, action)`, tapi hanya untuk kenyamanan. Server tetap menolak.
- Password sementara ditampilkan sekali dalam dialog, dengan tombol salin. Tidak disimpan di state yang bertahan setelah dialog ditutup.
- Konfirmasi dialog untuk: nonaktifkan, reset password, ubah role.

---

## 4. Aturan bisnis ringkas

| Aturan | Penegakan |
|---|---|
| Admin tidak boleh ubah role atau nonaktifkan diri sendiri | `actor.id === target.id` → tolak |
| Admin aktif terakhir tidak boleh hilang | Transaksi `Serializable`, hitung Admin ACTIVE setelah perubahan, tolak jika 0 |
| Supervisor/Petugas/BM wajib ≥ 1 gedung | Cek saat buat, ganti role, dan cabut gedung terakhir |
| Ganti role ke Admin/Chief | Hapus baris `user_buildings` |
| Chief usul user baru | Chief membuat user `PENDING` tanpa password. Admin yang mengaktifkan |
| Nonaktifkan | `INACTIVE` + hapus sesi + audit, satu transaksi |
| Reset password | Password sementara tampil sekali, `mustChangePassword = true`, sesi dihapus |
| Audit | Setiap mutasi role, scope, status, password menulis `before/after` di transaksi yang sama |

### Keamanan login

- Pesan error generik ("email atau password salah"), termasuk untuk akun nonaktif atau terkunci. Hash dummy tetap dihitung untuk email tak dikenal agar waktu respons sama.
- Kunci akun 15 menit setelah 5 kali gagal (`failedAttempts`, `lockedUntil`). Reset ke 0 saat sukses.
- Hash password dengan argon2id (`@node-rs/argon2`). Itu satu-satunya dependency baru.
- Password minimal 12 karakter, tanpa aturan komposisi.
- Login sukses dan gagal masuk `audit_logs` (`LOGIN_OK`, `LOGIN_FAIL`). Untuk login gagal, simpan email yang dicoba di `after.email` dan `actorId = null`.

---

## 5. Daftar route (REST)

Prefix semua route: `/api`. Format respons sukses: `{ "data": ... }`. Daftar: `{ "data": [...], "page": 1, "pageSize": 20, "total": 134 }`. Format error: `{ "error": { "code": "FORBIDDEN", "message": "..." } }`.

### 5.1 Auth dan profil sendiri

| Method | Path | Siapa | Fungsi |
|---|---|---|---|
| POST | `/api/auth/login` | publik | Login. Body: `{ email, password }`. Set cookie sesi. |
| POST | `/api/auth/logout` | login | Hapus sesi saat ini. |
| GET | `/api/auth/me` | login | Profil sendiri + role + daftar gedung. Boleh walau `mustChangePassword`. |
| PATCH | `/api/auth/me` | login | Ubah nama sendiri. Body: `{ name }`. Tidak bisa ubah email, role, status. |
| POST | `/api/auth/change-password` | login | Body: `{ currentPassword, newPassword }`. Hapus sesi lain, set `mustChangePassword = false`. |

### 5.2 Users

| Method | Path | Siapa | Fungsi |
|---|---|---|---|
| GET | `/api/users` | Admin, Chief, BM | List. Query: `q`, `role`, `status`, `buildingId`, `page`, `pageSize`. BM hanya melihat user yang berbagi gedung dengannya. |
| POST | `/api/users` | Admin, Chief | Buat user. Body: `{ email, name, role, buildingIds }`. Admin → `ACTIVE` dan respons berisi password sementara sekali. Chief → `PENDING`, tanpa password. |
| GET | `/api/users/:id` | Admin, Chief, BM (dalam scope) | Detail + gedung. |
| PATCH | `/api/users/:id` | Admin | Ubah `name` dan `email` saja. |
| PUT | `/api/users/:id/access` | Admin | Ganti **role + gedung sekaligus** (atomik). Body: `{ role, buildingIds }`. Lihat catatan di bawah. |
| PATCH | `/api/users/:id/status` | Admin | Body: `{ status: "ACTIVE" \| "INACTIVE" }`. Untuk `PENDING → ACTIVE`, respons berisi password sementara sekali. Nonaktif menghapus semua sesi. |
| POST | `/api/users/:id/reset-password` | Admin | Buat password sementara baru. Respons berisi password sekali. |
| GET | `/api/users/:id/audit` | Admin | Riwayat audit untuk user ini (sebagai target atau aktor). Query: `page`, `pageSize`. |
| DELETE | `/api/users/:id/sessions` | Admin | Paksa logout semua sesi user tanpa menonaktifkan. |
| DELETE | `/api/users/:id/buildings/:buildingId` | Admin | Cabut satu gedung. Ditolak 409 bila itu gedung terakhir dan role mewajibkan gedung. |
| DELETE | `/api/users/:id` | — | **Selalu 405.** User tidak dihapus, hanya dinonaktifkan. |

Catatan `PUT /access`: role dan gedung harus berubah bersama supaya aturan "wajib ≥ 1 gedung" tidak bisa dilanggar di antara dua request. Karena itu tidak ada `PATCH /role` terpisah dan tidak ada `POST` untuk menambah satu gedung. Menambah gedung dilakukan lewat `PUT /access` dengan daftar lengkap.

### 5.3 Audit global

| Method | Path | Siapa | Fungsi |
|---|---|---|---|
| GET | `/api/audit-logs` | Admin | Query: `actorId`, `action`, `entityType`, `from`, `to`, `page`, `pageSize`. Maksimum rentang 90 hari per query. |

Tidak ada `POST`, `PATCH`, `PUT`, atau `DELETE` untuk audit log.

### 5.4 Matriks izin per route

| Route | Admin | Chief | BM | Supervisor/Petugas |
|---|---|---|---|---|
| `GET /users`, `GET /users/:id` | ✅ semua | ✅ semua | ✅ scope gedung | ❌ |
| `POST /users` | ✅ ACTIVE | ✅ PENDING saja | ❌ | ❌ |
| `PATCH /users/:id`, `PUT /access`, `PATCH /status`, `reset-password` | ✅ (bukan diri sendiri untuk role/status) | ❌ | ❌ | ❌ |
| `DELETE /users/:id/sessions`, `DELETE /users/:id/buildings/:bid` | ✅ | ❌ | ❌ | ❌ |
| `GET /users/:id/audit`, `GET /audit-logs` | ✅ | ❌ | ❌ | ❌ |
| `/auth/me`, `/auth/change-password`, `/auth/logout` | ✅ | ✅ | ✅ | ✅ |

### 5.5 Kode status

| Status | Kapan |
|---|---|
| 200 / 201 / 204 | Sukses / dibuat / sukses tanpa isi |
| 401 | Tidak login, sesi kedaluwarsa, atau user nonaktif |
| 403 | Login tapi tidak punya izin, atau `PASSWORD_CHANGE_REQUIRED`, atau aturan "diri sendiri" |
| 404 | Tidak ada, **atau di luar scope** (agar ID tidak bisa dienumerasi) |
| 405 | Method tidak didukung, termasuk `DELETE /users/:id` |
| 409 | Melanggar invarian: admin terakhir, gedung kosong, email sudah dipakai, transisi status tidak sah |
| 422 | Input gagal validasi zod |
| 423 | Akun terkunci (hanya dari login; pesan tetap generik di body) |
| 429 | Opsional, bila nanti rate limit per IP ditambahkan |

---

## 6. Halaman UI

| Route | Siapa | Isi |
|---|---|---|
| `/login` | publik | Form login |
| `/users` | Admin, Chief, BM | List, cari, filter role/status/gedung, paginasi |
| `/users/new` | Admin, Chief | Form + pilih gedung. Chief melihat label "diajukan ke Admin" |
| `/users/[id]` | Admin edit, lainnya baca | Role, gedung, status, reset password, tab Log |
| `/users/audit` | Admin | Log global + filter |
| `/profile` | semua | Profil sendiri + ganti password |

Supervisor dan Petugas tidak melihat menu `/users`, hanya `/profile`.

---

## 7. Urutan kerja

1. **Schema + migrasi + seed Admin pertama.** Email dan password dari env (`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`), `mustChangePassword = true`. *Selesai kalau:* `prisma migrate dev` bersih dan seed bisa diulang (upsert).
2. **Auth inti:** `session.ts`, `dal.ts`, `permissions.ts`, route `/api/auth/*`, `proxy.ts`. *Selesai kalau:* halaman terlindungi redirect ke `/login`, user INACTIVE langsung ditolak di request berikutnya.
3. **`service.ts` + `schemas.ts` + test.** *Selesai kalau* test lulus untuk:
   - ubah role atau status sendiri ditolak
   - admin terakhir tidak bisa dinonaktifkan atau diturunkan
   - Supervisor tanpa gedung ditolak (buat, ganti role, cabut gedung terakhir)
   - ganti role ke Chief menghapus gedung
   - scope BM: user di luar gedungnya menghasilkan 404
   - Chief tidak bisa membuat user `ACTIVE`
   - nonaktifkan menghapus sesi
   - audit gagal membatalkan perubahan
4. **Route `/api/users/**` + `/api/audit-logs`.** *Selesai kalau:* setiap baris tabel 5.2 dan 5.3 punya satu test request, dan `DELETE /api/users/:id` mengembalikan 405.
5. **UI `/users`, `/users/new`, `/users/[id]`, `/profile`.**
6. **`/users/audit`** + tab Log per user.

Test cukup di level service dan route dengan runner yang sudah dipakai repo (kalau belum ada, Vitest). Tidak perlu test UI untuk fitur ini.

---

## 8. Yang sengaja dilewati

- Reset password lewat email (belum ada infrastruktur email). Admin membuat password sementara. Upgrade kalau SMTP sudah ada.
- 2FA, SSO, rate limit per IP, retensi audit log, tabel `roles`/`role_permissions`, dan `user_families`.

## 9. Risiko

- Repo belum diperiksa. Cek apakah sudah ada auth, `zod`, dan test runner sebelum mulai.
- Kunci akun setelah 5 kali gagal bisa dipakai orang lain untuk mengunci akun target. Untuk aplikasi internal ini diterima, dan Admin bisa membuka kunci lewat reset password.
- "Tim = gedung + family" masih asumsi. Skema `user_buildings` tidak perlu diubah kalau `user_families` ditambah nanti.
- Tabel `audit_logs` akan tumbuh cepat karena login ikut dicatat. Indeks `created_at` sudah ada. Siapkan kebijakan retensi sebelum produksi lama.
- Serializable transaction bisa gagal saat dua Admin mengubah akses bersamaan. Itu sengaja, dan klien menerima 409 untuk dicoba ulang.
