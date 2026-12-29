# Inventory — Implementation Plan

**Stack:** Next.js 16 App Router · React 19 · TypeScript · Tailwind 4 · Prisma 7 · PostgreSQL  
**Prasyarat:** Work Order Management (modul 4) sudah matang.  
**Dependensi modul:** Work Order (4) — `wo_parts_used` ditambahkan di sini; pemakaian part lewat WO mengurangi stok.  
**Output agent:** dokumen ini sebagai kontrak implementasi.

---

## Target State

Ketika agent selesai, sistem harus memiliki:

1. **Schema & migrations**
   - `spare_parts` (kode, nama, satuan, min_stock, …)
   - `stock_balances` (part_id, building_id, qty) — unique (part_id, building_id)
   - `stock_movements` (IN | OUT | ADJUST, qty, reason?, ref_type, ref_id, building_id, part_id)
   - `part_equipment_types` (part_id ↔ equipment_type_id)
   - `purchase_requests` (+ items / status / approval)
   - `wo_parts_used` (atau setara) di sisi WO: link WO ↔ part ↔ qty; mutasi OUT otomatis saat part dipakai di WO
   - Permission `inv:*` seed idempotent (pola `wo:*` / `pm:*`)
   - Constraint: stok tidak boleh minus (check di transaksi + optional DB check)

2. **Domain service**
   - `lib/inventory/` — master part, balance query, movement (IN/OUT/ADJUST), stock opname, low-stock, PR create/approve, consume-from-WO
   - Semua mutasi stok dalam **satu transaksi**: update `stock_balances` + insert `stock_movements`
   - OUT dari WO: dipanggil dari service WO (hook), bukan endpoint terbuka untuk Petugas
   - qty setelah mutasi < 0 → 409 `INSUFFICIENT_STOCK` (tidak pernah minus)

3. **Authorization & scope**
   | Role             | Scope data        | Aksi |
   |------------------|-------------------|------|
   | Admin            | All               | CRUD master part |
   | Chief            | All               | Approve adjustment & PR, export |
   | Building Manager | Gedung            | Lihat, approve PR di atas batas |
   | Supervisor       | Tim / building    | Request part, stock opname |
   | Petugas          | Stok gedungnya (lihat) | Pakai part **hanya lewat WO** |

   - Out-of-scope → 404
   - Default deny
   - Petugas **tidak** punya permission ubah stok langsung

4. **Aturan tulis (Fase 3)**
   - Zod satu file, update schema `.strict()`
   - Adjustment: wajib `reason` + approval Chief (status PENDING → APPROVED)
   - PR: Supervisor request → approval sesuai batas (BM / Chief)
   - Stock opname: catat selisih sebagai ADJUST (dengan reason) + approval bila policy mengharuskan
   - Consume via WO: atomic dengan update WO parts; gagal stok → WO part add gagal (409)

5. **Fitur bisnis**
   - Master part + kompatibilitas equipment type
   - Stok per gedung
   - Mutasi: IN (penerimaan), OUT (otomatis dari WO), ADJUST (opname / koreksi)
   - Low-stock alert (qty < min_stock per building)
   - Purchase request + approval
   - Stock opname

6. **API (draft)**
   | Method | Path | Izin |
   |--------|------|------|
   | GET/POST | `/api/inventory/parts` | `inv:read` / `inv:part-manage` |
   | GET/PATCH | `/api/inventory/parts/:id` | `inv:read` / `inv:part-manage` |
   | GET | `/api/inventory/balances` | `inv:read` (scope building) |
   | GET | `/api/inventory/movements` | `inv:read` |
   | POST | `/api/inventory/movements/in` | `inv:stock-in` |
   | POST | `/api/inventory/movements/adjust` | `inv:adjust` → PENDING |
   | POST | `/api/inventory/adjustments/:id/approve` | `inv:adjust-approve` |
   | POST | `/api/inventory/opname` | `inv:opname` |
   | GET | `/api/inventory/low-stock` | `inv:read` |
   | GET/POST | `/api/inventory/purchase-requests` | `inv:pr-read` / `inv:pr-create` |
   | POST | `/api/inventory/purchase-requests/:id/approve` | `inv:pr-approve` |

   Consume part **bukan** endpoint publik Petugas — dipanggil dari `lib/work-orders` saat add/update `wo_parts_used`.

7. **UI**
   - `/inventory` — balances + low-stock
   - `/inventory/parts`, `/inventory/parts/[id]`, `/inventory/parts/new`
   - `/inventory/movements`
   - `/inventory/opname`
   - `/inventory/purchase-requests`
   - Role-aware; WIB; tidak ada restricted DOM tersembunyi

8. **Integrasi WO**
   - Tambah model/tabel `wo_parts_used` (wo_id, part_id, qty, building_id, …)
   - Saat WO menambah/mengubah part used → service inventory `consume(tx, …)` dalam transaksi yang sama
   - Rollback stok jika WO transition gagal (satu tx)
   - Tidak boleh minus → 409 ke caller WO

9. **Tests**
   - Authz real path: permission + building scope + Petugas tidak bisa adjust/IN
   - Integration: IN, OUT via WO, ADJUST+approve, insufficient stock 409, concurrent consume, low-stock query, PR flow
   - Tidak ada fake passes

10. **Verifikasi & deploy**
    - tsc, lint, security + integration tests, build pass
    - `prisma migrate deploy` per env sebelum start
    - Re-login setelah seed `inv:*`
    - Tree dirty; no auto-commit

---

## Allowed Actions

- Meniru pola WO/PM: `lib/work-orders/service.ts`, authorization, migrations, tests, `package.json` scripts
- Menambah schema + migration + `inv:*` seed
- Menambah `lib/inventory/` + Zod shared
- Menambah API routes + UI `/inventory…`
- Hook consume ke service WO + tabel `wo_parts_used`
- Tests security + integration
- `prisma generate` / migrate / tsc / lint / test / build
- Update `package.json` test scripts bila perlu; **tidak** menambah dependency

---

## Forbidden Actions

1. Menambah dependency baru
2. Membiarkan stok minus (harus 409 di transaksi)
3. Endpoint ubah stok untuk Petugas (hanya lewat WO)
4. Adjustment tanpa reason atau tanpa approval Chief
5. `db push` / migrate di `next start`
6. Duplikasi logic WO; consume harus dipanggil dari service WO dalam tx yang sama
7. Fake / relaxed security tests
8. Commit/push otomatis
9. Scope lintas gedung untuk BM/Supervisor/Petugas
10. Metrik buatan / restricted DOM tersembunyi

---

## Data Model (usulan minimal)

```prisma
model SparePart {
  id        String   @id @default(cuid())
  code      String   @unique
  name      String
  unit      String   // pcs, liter, …
  minStock  Int      @default(0)
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  balances  StockBalance[]
  movements StockMovement[]
  equipmentTypes PartEquipmentType[]
}

model StockBalance {
  id         String @id @default(cuid())
  partId     String
  buildingId String
  qty        Int    @default(0)
  updatedAt  DateTime @updatedAt
  part       SparePart @relation(...)
  @@unique([partId, buildingId])
  @@index([buildingId])
}

model StockMovement {
  id         String   @id @default(cuid())
  partId     String
  buildingId String
  type       StockMovementType // IN | OUT | ADJUST
  qty        Int      // signed: IN+, OUT-, ADJUST+/-
  reason     String?
  refType    String?  // WO | PR | OPNAME | MANUAL
  refId      String?
  createdById String
  createdAt  DateTime @default(now())
  status     MovementStatus @default(POSTED) // PENDING | POSTED | REJECTED (untuk ADJUST)
  // …
}

model PartEquipmentType {
  partId          String
  equipmentTypeId String
  @@id([partId, equipmentTypeId])
}

model PurchaseRequest {
  id          String   @id @default(cuid())
  buildingId  String
  status      PrStatus // DRAFT | SUBMITTED | APPROVED | REJECTED | FULFILLED
  // items, approvals, …
}

// Di sisi WO (migration terpisah atau bersama):
model WoPartUsed {
  id         String @id @default(cuid())
  workOrderId String
  partId     String
  buildingId String
  qty        Int
  // …
}
```

Index: balances (buildingId), movements (partId, buildingId, createdAt), low-stock query via balances + minStock.

---

## Permission Codes (usulan)

| Code | Keterangan |
|------|------------|
| `inv:read` | Lihat part, balance, movement, low-stock (scope building) |
| `inv:part-manage` | CRUD master part + kompatibilitas |
| `inv:stock-in` | Penerimaan stok (IN) |
| `inv:adjust` | Ajukan adjustment / opname |
| `inv:adjust-approve` | Approve/reject adjustment (Chief) |
| `inv:opname` | Stock opname |
| `inv:pr-create` | Buat purchase request |
| `inv:pr-read` | Lihat PR |
| `inv:pr-approve` | Approve PR (BM/Chief sesuai batas) |

Petugas: hanya `inv:read` (building scope). Tidak ada `inv:stock-out` publik — OUT hanya via WO service.

---

## Integrasi WO (wajib)

```
// di lib/work-orders saat add/update parts:
await tx.$transaction(async (tx) => {
  // … update WO
  await inventory.consume(tx, {
    workOrderId, partId, buildingId, qty, userId
  })
  // consume: SELECT balance FOR UPDATE → qty check → update balance → insert movement OUT
})
```

- Gagal stok → throw → rollback seluruh tx
- Jangan generate movement di luar transaksi WO

---

## Urutan implementasi

1. Schema + migration (tables + inv:* seed) → migrate deploy → generate  
2. Permission matrix + access-control  
3. Zod schemas (strict)  
4. `lib/inventory` service (balance, movement, consume, opname, PR)  
5. Hook `wo_parts_used` + consume di service WO  
6. API routes  
7. UI `/inventory…`  
8. Tests authz + integration (termasuk insufficient stock & concurrent)  
9. tsc / lint / build / grep clean  

---

## Definition of Done

- [ ] Migration applied; stok tidak pernah minus
- [ ] OUT hanya lewat WO dalam satu transaksi
- [ ] Adjustment + reason + Chief approval
- [ ] PR flow + scope building
- [ ] Low-stock list benar
- [ ] Petugas read-only stok; tidak bisa mutasi langsung
- [ ] Authz + integration tests hijau
- [ ] tsc, lint 0 error, build pass
- [ ] Re-login note setelah seed permission
- [ ] Tree dirty, siap review

---

*Kontrak implementasi. Deviasi material (permission set, kapan stok di-reserve vs consume, batas approve PR) harus dicatat sebelum merge.*
