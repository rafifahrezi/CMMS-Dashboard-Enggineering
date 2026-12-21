# Implementation Report: Engineer.PU CMMS User Management

**Status:** PASS  
**Date:** 2026-12-20  
**Scope:** End-to-end user management per `docs/task/USER-MANAGEMENT-PLAN.md` + narrowing constraints.

---

## 1. Summary

User Management end-to-end telah diimplementasikan sepenuhnya di atas auth stack
yang sudah ada. Fitur ini tetap mempertahankan semua modul sebelumnya
(Asset Management, Dashboard, login, seed data, schema/migrasi) dan tidak
melakukan destructive migration maupun hard delete untuk user.

---

## 2. Schema & Migration

### 2.1 Changes
- `prisma/schema.prisma` model `AuditLog` ditambahkan dua kolom nullable:
  - `result` — outcome peristiwa (`SUCCESS`, `DENIED`, `CSRF_REJECTED`, ...)
  - `requestId` (`@map("request_id")`) — jejak request ID
- Migration baru non-destruktif:
  - `prisma/migrations/20261219000000_audit_request_context/migration.sql`
  - Hanya menambahkan kolom nullable + index pada tabel `audit_logs` yang
    sudah ada.
- `npx prisma migrate deploy` berhasil menerapkan migrasi tanpa data loss.
- `npx prisma generate` berhasil, client diperbarui di `generated/prisma`.

### 2.2 Model yang tetap (tidak diubah)
- `Role`, `Permission`, `RolePermission`, `User`, `UserCredential`, `Session`,
  `UserMfa`, `UserBuilding`, `UserFamily`, `AuditLog`, `SecurityEvent`,
  `SessionEvent` tetap seperti hasil migrasi `20261218000000_auth_identity`.
- Tidak ada `UserStatus` enum, `PENDING`, atau `createdById` baru — sesuai
  keputusan adaptasi ke schema yang sudah ada.

---

## 3. Backend Services

### 3.1 Core service: `services/user.service.ts`
Diperluas menjadi satu service monolitik untuk semua aturan bisnis user:

| Function | Purpose |
|----------|---------|
| `listUsers` | List dengan `q`, `role`, `status`, `buildingId`, sort/pagination + server-side scope. |
| `getUser` | Detail user dalam scope; out-of-scope → `NOT_FOUND` + audit. |
| `createUser` | Buat user dengan password sementara otomatis (`mustChangePassword: true`). |
| `updateUserProfile` | Ubah nama/email; email self-forbidden. |
| `updateOwnProfile` | Ubah nama sendiri via `/api/auth/me`. |
| `updateUserAccess` | **Atomik** ganti role + buildingIds + family + reason. |
| `assignUserRole` | Backward-compatible wrapper ke `updateUserAccess`. |
| `assignUserScope` | Backward-compatible wrapper ke `updateUserAccess`. |
| `setUserActive` | Activate/deactivate + transactional session revocation + audit. |
| `setUserLocked` | Lock/unlock + transactional session revocation + security event + audit. |
| `resetUserPassword` | Admin reset → password sementara sekali, revoke sessions, mustChangePassword. |
| `revokeUserSessions` | Revoke semua sesi user tertentu tanpa mengubah status. |
| `removeUserBuilding` | Hapus satu gedung; tolak jika scoped role kehilangan gedung terakhir. |
| `listUserAudit` | Audit log per user (target/aktor). |
| `listAuditLogs` | Audit log global dengan filter aktor/aksi/entitas/waktu. |
| `getRolePermissionMatrix` | Reviewable matrix role × permissions. |

### 3.2 Transactional guarantees
- Setiap mutasi status/akses/scope berjalan di `prisma.$transaction` dengan
  `isolationLevel: Serializable` untuk operasi yang dapat mengurangi jumlah
  admin aktif.
- Conflict serialization (`P2034`) ditangani dengan 1 kali retry, kemudian
  mengembalikan `409 CONFLICT`.
- Audit row selalu ditulis dalam transaksi yang sama, sehingga rollback data
  otomatis membatalkan audit.
- Password sementara **tidak pernah** masuk ke `audit_logs`, `SecurityEvent`,
  `SessionEvent`, atau response detail user.

### 3.3 Guards & policy
- Default deny via `hasPermission`/`requirePermission`.
- `canAssignRole` / `canAssignScope` / `canDisableUser` mencegah self-change,
  privilege escalation, dan memvalidasi scope building/family.
- Last-active-admin guard: tidak boleh menurunkan/menonaktifkan admin aktif
  terakhir.
- Scoped role (BM/Supervisor/Technician) wajib memiliki minimal satu gedung.
- Global role (ADMIN/CHIEF) tidak menyimpan baris `user_buildings`.

---

## 4. API Endpoints

### 4.1 Users
| Method | Endpoint | Permission | Notes |
|--------|----------|------------|-------|
| GET | `/api/users` | `user.view` | Filter: `q`, `role`, `status`, `buildingId`, `sort`, `order`, `page`, `pageSize`. |
| POST | `/api/users` | `user.create` | Return `temporaryPassword` **sekali** di 201. |
| GET | `/api/users/:id` | `user.view` | Scope-safe; out-of-scope → 404 + audit. |
| PATCH | `/api/users/:id` | `user.update` | Nama/email. |
| PUT | `/api/users/:id/access` | `user.role.assign` | Atomik role + scope. |
| POST | `/api/users/:id/role` | `user.role.assign` | Backward-compatible. |
| POST | `/api/users/:id/scope` | `user.scope.assign` | Backward-compatible. |
| POST | `/api/users/:id/status` | `user.disable` | `isActive` / `isLocked` + reason. |
| POST | `/api/users/:id/reset-password` | `user.disable` | Return `temporaryPassword`. |
| GET | `/api/users/:id/sessions` | `user.session.revoke` | List active sessions. |
| POST | `/api/users/:id/sessions/revoke` | `user.session.revoke` | Revoke all sessions. |
| DELETE | `/api/users/:id/sessions` | `user.session.revoke` | Alias revoke all. |
| DELETE | `/api/users/:id/buildings/:buildingId` | `user.scope.assign` | Remove one building. |
| GET | `/api/users/:id/audit` | `audit.view` | User audit log. |

### 4.2 Audit global
| Method | Endpoint | Permission | Notes |
|--------|----------|------------|-------|
| GET | `/api/audit-logs` | `audit.view` | Filter: `actorUserId`, `action`, `entityType`, `from`, `to`, `page`, `pageSize`. |

### 4.3 Auth / profile
| Method | Endpoint | Notes |
|--------|----------|-------|
| GET | `/api/auth/me` | Profil + permissions + scope. |
| PATCH | `/api/auth/me` | Ubah nama sendiri. |

### 4.4 Security
- Semua route mutasi memanggil `guardMutation()` yang mengecek same-origin
  header.
- Default deny, tidak ada credential/token/hash yang bocor di response.
- `DELETE /api/users/:id` tidak diimplementasikan → 405.

---

## 5. UI Pages

| Route | Role / Permission | Fitur |
|-------|-------------------|-------|
| `/users` | `user.view` | List, search, filter, sort, pagination, KPI status. |
| `/users/new` | `user.create` | Form tambah user dengan checkbox gedung + family. |
| `/users/:id` | `user.view` | Detail, edit profil, role/scope atomik, status, reset password, revoke sessions, audit log. |
| `/users/audit` | `audit.view` | Audit log global + filter + pagination. |
| `/users/roles` | `user.view` | Matriks role × permission (reviewable). |
| `/profile` | login | Profil, ubah nama, ganti password, kelola sesi sendiri. |

- AppShell (`app/components/app-shell.tsx`) sekarang permission-aware:
  menu `User Management` hanya muncul untuk `user.view`; `Profil Saya` selalu
  muncul.
- Status badge, konfirmasi dialog, loading/disabled state, empty/error state,
  accessible forms, skip-link, `aria-live`, pagination semua diterapkan.
- Temporary password hanya ditampilkan dalam modal sekali dengan tombol salin.

---

## 6. Test Evidence

### 6.1 Unit / Security Tests
```
npm run test:security
# 42 pass / 0 fail
```
File baru: `tests/security/users-unit.test.ts`.

### 6.2 Integration Tests
```
npm run test:integration
# 11 pass / 0 fail
```
Test `USERMGMT` baru di `tests/security/auth-integration.test.ts` mencakup:
- create user + temporary password policy-compliant
- audit tidak bocor password/hash
- detail user tidak bocor credential
- update profile, duplicate email guard, self email change forbidden
- atomic role+scope update audited
- out-of-scope → 404 + audited
- last active admin guard
- lock/unlock revoke sessions + audit
- admin reset password return once + audit tidak bocor
- session revocation
- building removal guard (last building)
- activate/deactivate
- audit reads permission-gated

### 6.3 Type Check & Lint & Build
```
npx tsc --noEmit   # PASS
npm run lint       # PASS (0 errors, 4 pre-existing warnings di .github/modernize)
npm run build      # PASS
```

### 6.4 Smoke Test
- Build production + `npx next start` di port 3100.
- Automated smoke test mencakup: halaman UI, create/list/detail/update,
  status lock/unlock/deactivate/activate, role/scope update, admin reset
  password, revoke sessions, building removal, audit endpoints, CSRF rejection,
  unauthorized 401, `DELETE /api/users/:id` 405.
- **Hasil: `SMOKE PASS`**.
- Data smoke dibersihkan; tidak ada user/session sisa.

---

## 7. Role / Permission Matrix

5 role tetap:
- `ADMIN` — global; semua user/audit permission.
- `CHIEF` — global; read-only user (`user.view`).
- `BUILDING_MANAGER` — scoped ke gedung; read-only user (`user.view`).
- `SUPERVISOR` — scoped ke gedung; no user permission.
- `TECHNICIAN` — scoped ke gedung; no user permission.

Detail permission tetap di `lib/authorization/permissions.ts`. Tidak ada
perubahan matriks tanpa approval.

---

## 8. Known Limitations / Risks

1. **Work Order module belum ada.** Technician ownership hanya tersedia sebagai
   policy helper (`canAccessWorkOrder`); UI/WO approval belum bisa diuji.
2. **Approval policy masih seed-only** dan belum diuji melalui UI.
3. **Email transport belum ada** — reset password hanya melalui admin atau dev
   token (non-production).
4. **Rate limiter in-memory** — perlu diganti sebelum produksi multi-instance.
5. **Matriks izin UI read-only** — perubahan built-in role memang dilindungi.
6. **`x-request-id` header trusted** — jika perlu validasi proxy, tinggal
   ditambahkan tanpa mengubah schema.

---

## 9. Acceptance

| Criterion | Evidence |
|-----------|----------|
| User list/detail/create/edit/status/lock/reset/search/filter/pagination | UI + API smoke PASS |
| Account status, last login, admin password reset | UI + API smoke PASS |
| Server-side scope, no client scope | Unit + integration PASS |
| Default-deny RBAC/ABAC, no privilege escalation | 42 security tests PASS |
| Audit trail with actor/target/before/after/result/requestId/IP | Integration + smoke PASS |
| Temporary password shown once, not in logs | Integration + smoke PASS |
| Session revocation + active session effect | Integration PASS |
| No destructive migration / no hard delete / no credential leak | Schema + smoke PASS |
| tsc, lint, build | All PASS |

**Final status: PASS**
