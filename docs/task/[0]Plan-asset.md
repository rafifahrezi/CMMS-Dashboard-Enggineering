# Implementation Plan — Asset Management (`/assets`)

CMMS Engineer.PU. Asumsi stack: Next.js (App Router) + Prisma + PostgreSQL, sesuai `prisma/schema.prisma` dan sidebar.

## Urutan Kerja

| Fase | Isi | Selesai kalau |
|---|---|---|
| 0. Blocker | Auth, `User` + `UserBuilding`, `AuditLog`, seed 5 user uji (1 per role, 2 gedung) | Login jalan, `session.user` punya `role` dan `buildingIds` |
| 1. Hardening DB | Cek data, FK komposit, index, kolom audit | Migrasi lolos di data 1.247 aset |
| 2. Authz + baca | `authz.ts`, service list/detail, API GET | Supervisor gedung A dapat 404 untuk aset gedung B |
| 3. Tulis | Create, update, ubah status | Semua aturan status dan lokasi tertolak dengan benar |
| 4. UI | List, detail, form | Filter berbasis URL, tombol sesuai role |
| 5. Export + QR | CSV, label QR | Export mengikuti scope |
| 6. Nanti | Import via UI, tab riwayat, scope Petugas berbasis WO | Setelah modul WO ada |

---

## Fase 0: Tabel Minimal

```prisma
enum Role { ADMIN CHIEF BUILDING_MANAGER SUPERVISOR PETUGAS }

model User {
  id        Int      @id @default(autoincrement())
  email     String   @unique
  name      String
  role      Role
  active    Boolean  @default(true)
  buildings UserBuilding[]
}
model UserBuilding {
  userId     Int
  buildingId Int
  @@id([userId, buildingId])
}
model AuditLog {
  id        BigInt   @id @default(autoincrement())
  userId    Int
  action    String
  entity    String
  entityId  String
  before    Json?
  after     Json?
  createdAt DateTime @default(now())
  @@index([entity, entityId])
}
// model Asset: tambah
//   createdById Int?, updatedById Int?, retiredAt DateTime?
//   @@index([buildingId, status])
```

Perubahan dari usulan sebelumnya: izin disimpan **di kode** (map konstanta), bukan tabel `role_permissions`. Tabel itu baru berguna kalau role perlu diubah dari UI.

---

## Fase 1: Jaga Konsistensi Lokasi di Database

Ini mengganti validasi lantai dan ruang di aplikasi. Penjaga di database lebih kuat dan lebih sedikit kode.

Pertama, cek data yang sudah ada:

```sql
SELECT a.id, a.asset_code FROM assets a
JOIN floors f ON f.id = a.floor_id
LEFT JOIN rooms r ON r.id = a.room_id
WHERE f.building_id <> a.building_id
   OR (r.id IS NOT NULL AND r.floor_id <> a.floor_id);
```

Perbaiki hasilnya sampai kosong. Baru buat migrasi (`prisma migrate dev --create-only`, lalu isi SQL ini):

```sql
ALTER TABLE floors ADD CONSTRAINT floors_id_building_uk UNIQUE (id, building_id);
ALTER TABLE rooms  ADD CONSTRAINT rooms_id_floor_uk     UNIQUE (id, floor_id);
ALTER TABLE assets ADD CONSTRAINT assets_floor_building_fk
  FOREIGN KEY (floor_id, building_id) REFERENCES floors (id, building_id);
ALTER TABLE assets ADD CONSTRAINT assets_room_floor_fk
  FOREIGN KEY (room_id, floor_id) REFERENCES rooms (id, floor_id);
```

`room_id` nullable tetap aman, karena FK komposit tidak dicek saat salah satu kolomnya NULL. Prisma tidak perlu tahu constraint ini, cukup tangkap error `P2003` dan ubah jadi 422.

---

## Fase 2: Otorisasi dan Scope

`lib/authz.ts` adalah satu-satunya tempat aturan akses:

```ts
export type Role = 'ADMIN'|'CHIEF'|'BUILDING_MANAGER'|'SUPERVISOR'|'PETUGAS'

const PERM = {
  'asset.read':   ['ADMIN','CHIEF','BUILDING_MANAGER','SUPERVISOR','PETUGAS'],
  'asset.write':  ['ADMIN','CHIEF','SUPERVISOR'],   // create + update
  'asset.oos':    ['ADMIN','CHIEF','SUPERVISOR'],   // ACTIVE <-> OUT_OF_SERVICE
  'asset.retire': ['CHIEF'],                        // approval = Chief
  'asset.export': ['ADMIN','CHIEF','BUILDING_MANAGER'],
  'asset.import': ['ADMIN'],
} as const satisfies Record<string, readonly Role[]>

export const can = (u: { role: Role }, p: keyof typeof PERM) =>
  (PERM[p] as readonly Role[]).includes(u.role)

export const allBuildings = (u: { role: Role }) => u.role === 'ADMIN' || u.role === 'CHIEF'

// dipakai di SEMUA query aset, tanpa pengecualian
export const assetScope = (u: { role: Role; buildingIds: number[] }) =>
  allBuildings(u) ? {} : { buildingId: { in: u.buildingIds } }
```

**Keputusan:** Admin tidak bisa RETIRED. Retire adalah approval, dan Admin tidak ikut approve (pemisahan tugas). Ini berbeda dari tabel lama yang memberi Admin "CRUD".

**Aturan pemakaian:**

- Detail aset memakai `findFirst({ where: { assetCode, ...assetScope(u) } })`. Kalau kosong, kembalikan **404**, bukan 403, supaya keberadaan aset gedung lain tidak bocor.
- Create dan update: `buildingId` baru harus ada di `u.buildingIds` (kecuali Admin/Chief). Berlaku untuk gedung lama dan baru saat aset dipindah.
- Menu atau tombol yang disembunyikan di UI hanya kosmetik. Penjaganya tetap di service.

---

## Fase 3: Aturan Tulis

**Validasi (zod, satu file dipakai API dan form).** Skema update memakai `.strict()`, jadi `assetCode`, `id`, dan `status` ditolak otomatis. Itulah cara membuat `asset_code` immutable tanpa kode tambahan. Status hanya berubah lewat endpoint status.

**Status:**

```ts
const NEXT = {
  ACTIVE: ['OUT_OF_SERVICE', 'RETIRED'],
  OUT_OF_SERVICE: ['ACTIVE', 'RETIRED'],
  RETIRED: [],                       // final
} as const

export async function changeStatus(u: SessionUser, code: string, to: AssetStatus, reason: string) {
  if (!can(u, to === 'RETIRED' ? 'asset.retire' : 'asset.oos')) throw new HttpError(403)
  return prisma.$transaction(async tx => {
    const a = await tx.asset.findFirst({ where: { assetCode: code, ...assetScope(u) } })
    if (!a) throw new HttpError(404)
    if (!NEXT[a.status].includes(to as never)) throw new HttpError(409, `${a.status} → ${to} tidak diizinkan`)
    const upd = await tx.asset.update({
      where: { id: a.id },
      data: { status: to, retiredAt: to === 'RETIRED' ? new Date() : null, updatedById: u.id },
    })
    await audit(tx, u, 'asset.status', a.id, { status: a.status }, { status: to, reason })
    return upd
  })
}
```

- `reason` wajib (min 5 karakter).
- PATCH pada aset RETIRED ditolak dengan 409 (read-only).
- Tidak ada endpoint DELETE sama sekali.
- Chief langsung eksekusi RETIRED, jadi tidak perlu tabel approval. Kalau Supervisor harus mengusulkan dulu, itu fase tambahan.

**Error mapper (satu tempat):** `P2002` → 409 "asset_code sudah ada", `P2003` → 422 "lokasi atau master tidak valid".

**Audit:** setiap create, update, dan ubah status menulis `audit_logs` **di transaksi yang sama** dengan perubahan datanya.

---

## Endpoint

| Method | Path | Izin |
|---|---|---|
| GET | `/api/assets?q&building&floor&room&category&type&status&page` | `asset.read` |
| POST | `/api/assets` | `asset.write`, status awal selalu ACTIVE |
| GET | `/api/assets/[code]` | `asset.read` |
| PATCH | `/api/assets/[code]` | `asset.write` |
| POST | `/api/assets/[code]/status` | `asset.oos` atau `asset.retire` |
| GET | `/api/assets/export` | `asset.export` |

Pakai `asset_code` di URL, bukan `id`. Kode unik dan tidak berubah, dan ini yang akan dibaca QR.

**List:** pagination di server (`pageSize` maksimal 100, urut `assetCode`). Pencarian memakai `contains` insensitif di `assetCode`, `noAsset`, dan `assetName`. Untuk 1.247 baris ini cepat tanpa index tambahan.

---

## Fase 4: UI

- Filter disimpan di URL (`searchParams`), jadi bisa dibookmark dan di-share.
- Dropdown berantai: gedung → lantai → ruang. Gedung hanya yang masuk scope user.
- Form memakai skema zod yang sama dengan API.
- Detail aset: tab Info dan Riwayat. Tab Riwayat diisi dari `audit_logs` dulu, nanti ditambah PM dan WO.
- Badge status: ACTIVE, OUT_OF_SERVICE, RETIRED. Aset RETIRED tampil tanpa tombol edit.

---

## Fase 5: Export dan QR

- **Export CSV** memakai filter dan scope yang sama dengan list, batas 10.000 baris, dicatat di audit log. Awali sel yang diawali `=`, `+`, `-`, `@` dengan `'` supaya tidak jadi formula di Excel. Tambahkan BOM UTF-8.
- **QR** berisi URL `/assets/{asset_code}` saja, tanpa data lain. Halaman tujuan tetap wajib login dan kena scope, jadi QR yang jatuh ke orang luar tidak membocorkan apa pun. Render dengan library `qrcode`, label cetak lewat CSS print.

---

## Pengujian (Minimal yang Wajib Lulus)

1. Supervisor gedung A membaca aset gedung B → **404**.
2. Supervisor memindahkan aset ke gedung di luar scope → **403**.
3. Lantai dari gedung lain atau ruang dari lantai lain → **422** (dari FK).
4. PATCH dengan `assetCode` atau `status` → **400**.
5. Supervisor set RETIRED → **403**. Chief set RETIRED lalu ACTIVE → **409**.
6. Export Building Manager hanya berisi gedungnya, dan ada baris di audit log.

## Definition of Done

- [ ] Semua query aset melewati `assetScope`. Cek dengan `grep` bahwa tidak ada `prisma.asset.find*` di luar service.
- [ ] Tidak ada jalur hard delete aset.
- [ ] Tiap perubahan tercatat di `audit_logs`.
- [ ] 6 tes di atas hijau.

## Dilewati dan Risiko

- **Petugas:** scope "aset di WO miliknya" belum bisa jalan karena tabel WO belum ada. Sementara, beri read-only di gedungnya, dan ganti setelah WO jadi.
- **Dilewati sengaja:** optimistic locking (dua orang edit bersamaan = yang terakhir menang, tapi terlacak di audit), pencarian trigram (naikkan kalau aset melewati puluhan ribu), scope per `equipment_family`, import lewat UI (CLI `import-assets.ts` cukup dulu), dan blokir master yang nonaktif di API (UI sudah menyaringnya).
- **Tidak dicek:** pola auth yang dipakai repo. Bagian `session.user.buildingIds` harus disesuaikan dengan itu.
- **Risiko terbesar:** migrasi FK komposit gagal kalau data lama belum bersih. Jalankan query cek di Fase 1 dulu, jangan langsung migrasi.