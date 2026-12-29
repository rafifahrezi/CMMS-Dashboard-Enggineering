

# Inventory Management — UI/UX Design Specification

**Project:** Engineer.PU — CMMS Dashboard  
**Module:** Inventory Management  
**Document:** `design.md`  
**Version:** 1.0  
**Status:** Design Specification  
**Design Direction:** Professional Enterprise / Industrial Operations Dashboard

---

# 1. Design Overview

## 1.1 Purpose

Inventory Management merupakan modul yang digunakan untuk mengelola material, spare parts, consumables, dan kebutuhan operasional maintenance dalam lingkungan pengelolaan gedung dan fasilitas.

Desain harus membantu pengguna memahami kondisi persediaan, memantau pergerakan barang, menemukan item, dan mengelola aktivitas inventory secara efisien.

Antarmuka harus mengutamakan:

- Operational visibility: pengguna dapat memahami kondisi inventory dengan cepat.
- Data accuracy: informasi stok harus konsisten dengan data backend.
- Traceability: setiap aktivitas inventory dapat ditelusuri.
- Usability: proses pencarian dan pengelolaan barang tidak kompleks.
- Access control: setiap pengguna hanya dapat mengakses data dan tindakan sesuai hak aksesnya.
- Integration: Inventory dapat terhubung dengan Work Order dan Maintenance Management sesuai kemampuan sistem yang tersedia.

## 1.2 Design Principles

| Principle | Description |
|---|---|
| Clarity | Informasi stok mudah dibaca dan dipahami. |
| Consistency | Komponen, warna, tabel, dan navigasi konsisten dengan Engineer.PU. |
| Efficiency | Aktivitas umum dapat dilakukan dengan langkah minimal. |
| Traceability | Perubahan inventory memiliki referensi dan riwayat. |
| Safety | Aksi kritis membutuhkan validasi dan konfirmasi. |
| Scalability | UI tetap nyaman ketika jumlah item dan transaksi meningkat. |

## 1.3 Design Constraints

Sebelum implementasi, lakukan pemeriksaan terhadap:

1. Existing Prisma schema dan database relations.
2. Existing Inventory models dan migration history.
3. Authentication Engine.
4. Authorization Engine dan permission catalog.
5. Existing RBAC, ABAC, dan scope-based access control.
6. Existing Work Order dan Maintenance Management integration.
7. Existing application shell, navigation, dan design tokens.

**Jangan membuat ulang authentication, authorization, sidebar, header, atau application shell yang sudah tersedia.**

---

# 2. Information Architecture

## 2.1 Inventory Navigation

Inventory Management memiliki struktur navigasi berikut.

| Menu | Purpose |
|---|---|
| Overview | Ringkasan kondisi inventory. |
| Item Catalog | Master data material dan spare parts. |
| Stock Levels | Monitoring ketersediaan stok. |
| Warehouses & Locations | Pengelolaan gudang dan lokasi penyimpanan. |
| Stock Movements | Riwayat transaksi dan pergerakan stok. |
| Material Requests | Permintaan material untuk operasional dan Work Order. |
| Receiving & Replenishment | Penerimaan barang dan pengelolaan kebutuhan pengadaan. |
| Inventory Reports | Pelaporan dan analisis inventory. |

Menu hanya boleh ditampilkan berdasarkan permission yang tersedia.

Jika suatu capability belum didukung backend, jangan menampilkan fitur tersebut sebagai fungsi aktif.

## 2.2 Recommended Navigation Hierarchy

```text
Inventory
│
├── Overview
│
├── Item Catalog
│   ├── All Items
│   ├── Item Details
│   └── Create / Edit Item
│
├── Stock Levels
│   ├── Stock Summary
│   └── Stock Details
│
├── Warehouses & Locations
│   ├── Warehouses
│   └── Storage Locations
│
├── Stock Movements
│   ├── All Movements
│   ├── Stock Receipt
│   ├── Stock Issue
│   ├── Stock Transfer
│   └── Stock Adjustment
│
├── Material Requests
│   ├── Request List
│   ├── Request Details
│   └── Create Request
│
├── Receiving & Replenishment
│   ├── Receiving
│   └── Replenishment
│
└── Inventory Reports
    ├── Stock Summary
    ├── Movement Report
    └── Consumption Report
```

Struktur di atas merupakan usulan information architecture. Sesuaikan dengan modul dan workflow yang telah tersedia.

---

# 3. Global UI Design System

## 3.1 Visual Direction

Gunakan visual identity Engineer.PU yang profesional, minimalis, dan berorientasi pada operasional engineering.

Karakteristik desain:

- Clean enterprise dashboard.
- Neutral background.
- Strong information hierarchy.
- Subtle borders and shadows.
- Compact but readable data tables.
- Consistent status indicators.
- Minimal decorative elements.
- High information density without visual clutter.

Hindari tampilan yang terlalu dekoratif, gradient berlebihan, atau penggunaan warna yang tidak memiliki makna operasional.

## 3.2 Color System

Gunakan existing design tokens apabila sudah tersedia.

Rekomendasi semantic color:

| Token | Suggested Color | Usage |
|---|---|---|
| Primary | Blue | Primary actions, navigation highlights. |
| Success | Green | Normal stock, completed operations. |
| Warning | Amber | Low stock, pending operations. |
| Danger | Red | Out of stock, critical errors. |
| Info | Cyan | Informational indicators. |
| Neutral | Slate | Text, borders, backgrounds. |

Status warna harus konsisten di seluruh halaman.

Contoh status inventory:

| Status | Semantic Color |
|---|---|
| In Stock | Success |
| Low Stock | Warning |
| Out of Stock | Danger |
| Pending | Warning |
| Completed | Success |
| Cancelled | Neutral |
| In Transit | Info |

Warna tidak boleh menjadi satu-satunya indikator status. Selalu sertakan label teks.

## 3.3 Typography

Gunakan typography yang sudah digunakan oleh aplikasi.

Rekomendasi hierarki:

| Element | Style |
|---|---|
| Page Title | Large, semibold |
| Section Title | Medium, semibold |
| Card Title | Small, medium |
| Body Text | Regular |
| Table Header | Small, medium |
| Metadata | Extra small, muted |
| KPI Value | Large, bold |

Angka kuantitas, harga, dan nilai inventory sebaiknya menggunakan format angka yang konsisten.

## 3.4 Spacing and Layout

Gunakan spacing scale yang konsisten.

- Page padding: 24px desktop.
- Section spacing: 24px.
- Card padding: 20–24px.
- Table cell padding: 12–16px.
- Form field spacing: 16px.
- Dialog padding: 24px.

Nilai tersebut merupakan rekomendasi dan harus disesuaikan dengan design system existing.

---

# 4. Inventory Overview

## 4.1 Purpose

Inventory Overview merupakan halaman utama untuk memberikan gambaran kondisi persediaan secara cepat.

Pengguna harus dapat memahami:

- Jumlah item yang terdaftar.
- Kondisi stok.
- Item yang memerlukan perhatian.
- Aktivitas inventory terbaru.
- Permintaan material yang masih berjalan.

## 4.2 Page Layout

```text
Inventory Overview
│
├── Page Header
│   ├── Title: Inventory Overview
│   ├── Description
│   └── Action: Export (if permitted)
│
├── KPI Summary
│   ├── Total Items
│   ├── Low Stock Items
│   ├── Out of Stock
│   └── Pending Requests
│
├── Stock Health
│   ├── In Stock
│   ├── Low Stock
│   └── Out of Stock
│
├── Inventory Insights
│   ├── Stock Distribution
│   └── Movement Trends
│
├── Operational Attention
│   ├── Critical Stock
│   └── Pending Material Requests
│
└── Recent Movements
```

## 4.3 KPI Cards

Rekomendasi KPI:

| KPI | Description |
|---|---|
| Total Items | Jumlah item aktif yang terdaftar. |
| Low Stock | Item yang berada di bawah batas minimum. |
| Out of Stock | Item dengan kuantitas tersedia nol. |
| Pending Requests | Permintaan material yang belum selesai. |

Setiap KPI card menampilkan:

- Label.
- Nilai aktual.
- Icon yang relevan.
- Deskripsi singkat.
- Optional trend comparison apabila data historis tersedia.

Jangan menampilkan persentase pertumbuhan atau trend jika perhitungannya tidak didukung data.

## 4.4 Stock Health Visualization

Gunakan horizontal stacked bar atau donut chart untuk memperlihatkan distribusi kondisi stok.

Kategori:

- In Stock.
- Low Stock.
- Out of Stock.

Visualisasi harus menggunakan data aktual berdasarkan scope pengguna.

## 4.5 Operational Attention

Bagian ini menampilkan item yang membutuhkan tindakan.

Contoh informasi:

| Item | Current Stock | Minimum Stock | Status |
|---|---:|---:|---|
| Air Filter | Actual | Actual | Low Stock |
| Pump Bearing | Actual | Actual | Out of Stock |

Data di atas hanya contoh struktur UI, bukan data produksi.

Pengguna dapat membuka detail item dari setiap baris.

## 4.6 Recent Stock Movements

Tampilkan transaksi terbaru dengan informasi:

- Transaction Reference.
- Item.
- Movement Type.
- Quantity.
- Warehouse.
- Date.
- Performed By.

Sediakan navigasi menuju Stock Movement Details.

---

# 5. Item Catalog

## 5.1 Purpose

Item Catalog digunakan untuk mengelola master data barang yang digunakan dalam operasional facility maintenance.

Contoh kategori:

- Spare Parts.
- Electrical Components.
- Mechanical Components.
- Plumbing Materials.
- HVAC Components.
- Safety Equipment.
- Consumables.

Kategori tersebut merupakan contoh. Gunakan kategori yang tersedia dalam database.

## 5.2 Item Catalog Page

### Header

- Page title: Item Catalog.
- Description: Manage inventory items and material information.
- Primary action: Add Item.
- Optional action: Export Items.

Tampilkan action hanya jika pengguna memiliki permission terkait.

### Search and Filters

Filter yang direkomendasikan:

- Search by item name.
- Item Code / SKU.
- Category.
- Warehouse.
- Stock Status.
- Active / Inactive.

Search dan filter harus mendukung kombinasi pencarian.

### Item Table

| Column | Description |
|---|---|
| Item Code | Unique item identifier. |
| Item Name | Nama material atau barang. |
| Category | Kategori item. |
| Unit | Satuan pengukuran. |
| Total Stock | Jumlah stok sesuai definisi sistem. |
| Minimum Stock | Batas minimum stok jika tersedia. |
| Status | Kondisi persediaan. |
| Actions | Detail dan tindakan yang diizinkan. |

Table behavior:

- Sortable columns.
- Pagination.
- Search.
- Filter.
- Row click untuk membuka detail.
- Loading skeleton.
- Empty state.
- Error state.

Jangan menghitung Total Stock dengan menjumlahkan data yang berbeda scope tanpa aturan agregasi yang jelas.

## 5.3 Create / Edit Item

Gunakan modal atau dedicated page sesuai kompleksitas form.

Field yang dapat dipertimbangkan:

| Field | Type | Requirement |
|---|---|---|
| Item Code | Text | Unique jika sistem menerapkan kode unik. |
| Item Name | Text | Required. |
| Description | Textarea | Optional. |
| Category | Select | Sesuai master category. |
| Unit of Measurement | Select | Sesuai satuan yang didukung. |
| Minimum Stock | Number | Jika tersedia dalam schema. |
| Maximum Stock | Number | Jika tersedia dalam schema. |
| Reorder Point | Number | Jika didukung proses replenishment. |
| Status | Select | Jika lifecycle item mendukung status. |

Validation:

- Required fields.
- Unique item code.
- Valid numeric values.
- Prevent negative quantities.
- Validate unit and category references.
- Display field-level validation errors.

## 5.4 Item Detail Page

Gunakan detail page dengan tab navigation.

```text
Item Details
│
├── Overview
├── Stock Levels
├── Movements
├── Material Requests
└── Audit History
```

### Overview

Tampilkan:

- Item code.
- Item name.
- Description.
- Category.
- Unit.
- Item status.
- Minimum stock.
- Reorder point, jika tersedia.

### Stock Levels

Tampilkan posisi stok berdasarkan warehouse dan storage location.

### Movements

Tampilkan riwayat transaksi untuk item terkait.

### Material Requests

Tampilkan permintaan material yang berhubungan dengan item apabila relasi tersebut tersedia.

### Audit History

Tampilkan perubahan informasi master data jika audit history tersedia.

---

# 6. Stock Levels

## 6.1 Purpose

Halaman Stock Levels digunakan untuk memantau kuantitas barang yang tersedia di setiap warehouse atau storage location.

Informasi stok harus merepresentasikan kondisi database yang sebenarnya.

## 6.2 Stock Metrics

Empat metrik berikut dapat digunakan jika sistem memiliki mekanisme yang mendukungnya:

| Metric | Definition |
|---|---|
| On-hand | Kuantitas fisik yang tercatat tersedia di lokasi. |
| Reserved | Kuantitas yang dialokasikan untuk kebutuhan tertentu. |
| Available | Kuantitas yang dapat digunakan setelah memperhitungkan reservation. |
| In-transit | Kuantitas yang sedang berpindah antar lokasi. |

Jika sistem belum mendukung reservation atau transfer in-transit, jangan menampilkan angka yang dibuat berdasarkan asumsi.

## 6.3 Stock Level Table

| Column | Description |
|---|---|
| Item Code | Identifier barang. |
| Item Name | Nama barang. |
| Warehouse | Gudang penyimpanan. |
| Location | Lokasi spesifik. |
| On-hand | Stok tercatat. |
| Reserved | Stok yang dialokasikan, jika tersedia. |
| Available | Stok tersedia, jika dapat dihitung secara valid. |
| Stock Status | Status berdasarkan kebijakan stok. |

## 6.4 Filters

- Warehouse.
- Location.
- Item Category.
- Stock Status.
- Item Search.

## 6.5 Stock Detail Drawer

Ketika pengguna memilih sebuah item, tampilkan detail posisi stok.

Informasi:

- Item information.
- Warehouse.
- Storage location.
- Quantity summary.
- Recent movement.
- Related transaction.

Gunakan drawer untuk pemeriksaan cepat tanpa meninggalkan halaman utama.

---

# 7. Warehouses & Locations

## 7.1 Purpose

Halaman ini digunakan untuk mengelola struktur penyimpanan barang.

## 7.2 Warehouse Overview

Tampilkan daftar warehouse dengan informasi:

- Warehouse name.
- Warehouse code.
- Address / location.
- Status.
- Number of items atau jumlah lokasi jika tersedia.
- Actions.

## 7.3 Warehouse Detail

Gunakan struktur hierarki:

```text
Warehouse
│
├── Warehouse Information
│
├── Storage Locations
│   ├── Zone A
│   │   ├── Rack A1
│   │   └── Rack A2
│   │
│   └── Zone B
│       ├── Rack B1
│       └── Rack B2
│
└── Stock Summary
```

Hierarki di atas hanya contoh visual. Ikuti struktur lokasi yang benar-benar digunakan dalam database.

## 7.4 Warehouse Form

Field yang dapat digunakan:

- Warehouse Code.
- Warehouse Name.
- Description.
- Address.
- Status.

## 7.5 Location Management

Location management dapat menampilkan:

- Location Code.
- Location Name.
- Parent Location.
- Warehouse.
- Status.

Jangan mengasumsikan adanya multi-level location jika model database hanya mendukung satu level.

---

# 8. Stock Movements

## 8.1 Purpose

Stock Movements merupakan halaman untuk menampilkan dan mengelola transaksi perubahan kuantitas inventory.

Setiap perubahan stok harus memiliki jejak transaksi yang dapat ditelusuri.

## 8.2 Movement Types

Jenis movement yang dapat dipertimbangkan:

| Movement Type | Description |
|---|---|
| Receipt | Barang masuk ke inventory. |
| Issue | Barang keluar dari inventory. |
| Transfer | Perpindahan antar warehouse atau location. |
| Adjustment | Penyesuaian stok. |
| Return | Pengembalian barang. |

Jenis transaksi yang aktif harus mengikuti implementasi backend.

## 8.3 Movement List

Header:

- Page title: Stock Movements.
- Description.
- Primary action sesuai permission dan workflow.

Filter:

- Movement Type.
- Date Range.
- Warehouse.
- Item.
- Transaction Reference.
- Performed By.

Table:

| Column | Description |
|---|---|
| Reference | Transaction reference. |
| Date | Transaction date. |
| Item | Item name. |
| Type | Movement type. |
| Quantity | Transaction quantity. |
| Source | Warehouse / location asal. |
| Destination | Warehouse / location tujuan. |
| Performed By | User yang melakukan transaksi. |
| Status | Transaction status jika tersedia. |

## 8.4 Movement Detail

Detail transaksi harus menampilkan:

- Transaction reference.
- Transaction type.
- Transaction date.
- Item.
- Quantity.
- Unit.
- Source location.
- Destination location.
- Related Work Order jika ada.
- Performed by.
- Notes.
- Audit information.

## 8.5 Transaction Safety

Untuk transaksi yang memengaruhi stok:

- Tampilkan konfirmasi sebelum submit.
- Validasi quantity.
- Validasi warehouse dan location.
- Cegah stok negatif kecuali aturan bisnis secara eksplisit mengizinkannya.
- Hindari double submission.
- Tampilkan error backend dengan pesan yang dapat dipahami.
- Jangan mengubah transaksi historis secara langsung jika sistem menerapkan immutable transaction records.

Koreksi transaksi harus mengikuti mekanisme reversal atau adjustment yang berlaku di backend.

---

# 9. Material Requests & Work Order Integration

## 9.1 Purpose

Material Requests digunakan untuk memantau permintaan material yang diperlukan untuk pekerjaan maintenance.

Inventory menjadi sumber informasi ketersediaan material, sedangkan Work Order Management tetap menjadi tempat pengelolaan pekerjaan dan eksekusinya.

## 9.2 Material Request List

Informasi yang direkomendasikan:

| Column | Description |
|---|---|
| Request Number | Nomor permintaan. |
| Requester | Pengguna yang mengajukan. |
| Work Order | Referensi Work Order jika terkait. |
| Item | Material yang diminta. |
| Requested Quantity | Jumlah permintaan. |
| Request Date | Tanggal pengajuan. |
| Status | Status permintaan. |
| Actions | Detail atau tindakan yang diizinkan. |

## 9.3 Request Detail

Tampilkan:

- Request information.
- Requester information.
- Related Work Order.
- Requested items.
- Requested quantities.
- Fulfillment information.
- Approval information jika workflow approval tersedia.
- Activity history.

## 9.4 Work Order Integration

Flow integrasi yang direkomendasikan:

```text
Work Order
    |
    v
Material Requirement
    |
    v
Material Request
    |
    v
Inventory Availability Check
    |
    v
Material Fulfillment
    |
    v
Stock Movement
    |
    v
Work Order Reference Updated
```

Diagram tersebut merupakan logical workflow, bukan bukti bahwa seluruh integrasi telah tersedia.

Pastikan:

- Work Order reference menggunakan relasi backend yang valid.
- Inventory tidak membuat duplikasi Work Order.
- Stock issue tercatat sebagai transaksi yang dapat ditelusuri.
- Kegagalan transaksi tidak meninggalkan perubahan stok parsial.
- Penggunaan material dapat ditelusuri kembali ke pekerjaan terkait.

Jangan memindahkan tanggung jawab eksekusi Work Order ke Inventory Management.

## 9.5 Request Status

Status berikut merupakan usulan UI dan harus disesuaikan dengan state machine backend.

| Status | Description |
|---|---|
| Draft | Permintaan masih disusun. |
| Submitted | Permintaan telah diajukan. |
| Pending Approval | Menunggu persetujuan jika berlaku. |
| Approved | Telah disetujui. |
| Partially Fulfilled | Sebagian kebutuhan telah dipenuhi. |
| Fulfilled | Seluruh kebutuhan telah dipenuhi. |
| Rejected | Permintaan ditolak. |
| Cancelled | Permintaan dibatalkan. |

Jangan menambahkan status baru ke UI jika backend tidak mengenalnya.

---

# 10. Receiving & Replenishment

## 10.1 Purpose

Halaman ini digunakan untuk mengelola penerimaan barang dan kebutuhan pengisian kembali stok.

## 10.2 Receiving

Receiving page dapat menampilkan:

- Receiving Reference.
- Source / Supplier jika tersedia.
- Received Date.
- Warehouse.
- Items.
- Received Quantity.
- Related Purchase Order jika tersedia.
- Receiving Status.

Receiving form dapat mencakup:

- Reference.
- Warehouse.
- Item.
- Quantity.
- Unit.
- Date.
- Notes.
- Attachment jika didukung.

Semua transaksi penerimaan harus mengikuti aturan validasi dan pencatatan stok yang berlaku.

## 10.3 Replenishment

Replenishment digunakan untuk membantu pengguna mengidentifikasi kebutuhan pengisian stok.

Contoh indikator:

- Item below minimum stock.
- Item at reorder point.
- Out-of-stock items.

Tabel rekomendasi:

| Item | Current Stock | Minimum Stock | Suggested Action |
|---|---:|---:|---|
| Item A | Actual | Actual | Review replenishment |
| Item B | Actual | Actual | Review replenishment |

Suggested quantity hanya boleh dihitung jika kebijakan replenishment dan data yang diperlukan benar-benar tersedia.

## 10.4 Procurement Boundary

Jangan mengasumsikan modul Inventory sudah memiliki:

- Supplier management.
- Purchase Order lifecycle.
- Procurement approval.
- Purchase price.
- Purchase invoice.
- Vendor payment.

Jika fitur procurement belum tersedia, tampilkan hanya informasi receiving dan replenishment yang didukung.

---

# 11. Inventory Reports

## 11.1 Purpose

Inventory Reports menyediakan informasi historis dan operasional untuk analisis persediaan.

## 11.2 Report Categories

| Report | Description |
|---|---|
| Stock Summary | Ringkasan stok per item dan warehouse. |
| Stock Movement | Riwayat transaksi inventory. |
| Low Stock Report | Daftar item dengan stok rendah. |
| Consumption Report | Penggunaan material dalam periode tertentu. |
| Warehouse Report | Ringkasan inventory berdasarkan warehouse. |

Kategori report harus disesuaikan dengan kemampuan query dan data yang tersedia.

## 11.3 Report Layout

```text
Inventory Reports
│
├── Report Header
│
├── Filter Panel
│   ├── Date Range
│   ├── Warehouse
│   ├── Category
│   └── Item
│
├── Summary Metrics
│
├── Visualization
│
├── Data Table
│
└── Export Actions
```

## 11.4 Visualization

Rekomendasi:

- Stock distribution chart.
- Movement trend chart.
- Consumption trend chart.
- Warehouse comparison chart.

Gunakan chart yang sesuai dengan tipe data.

Setiap chart harus menyediakan:

- Title.
- Description.
- Date range.
- Legend.
- Tooltip.
- Empty state.

## 11.5 Export

Jika export didukung:

- CSV.
- Excel.
- PDF.

Export harus menggunakan filter dan scope yang sama dengan data yang ditampilkan.

---

# 12. Role-Based Interface & Authorization

## 12.1 Principle

Inventory UI harus mengikuti existing Authorization Engine Engineer.PU.

Jangan membuat sistem role atau permission baru yang terpisah dari sistem authorization existing.

## 12.2 Role Considerations

Role yang perlu diperiksa pada repository:

- ADMIN.
- CHIEF.
- BUILDING_MANAGER.
- SUPERVISOR.
- TECHNICIAN.

Jangan mengasumsikan seluruh role memiliki hak akses Inventory yang sama.

## 12.3 Permission Mapping

Contoh permission namespace yang dapat dipertimbangkan:

| Permission | Purpose |
|---|---|
| `inventory:read` | Melihat inventory. |
| `inventory:create` | Membuat item atau data yang diizinkan. |
| `inventory:update` | Memperbarui data. |
| `inventory:delete` | Menghapus data jika diizinkan. |
| `inventory:movement:read` | Melihat stock movement. |
| `inventory:movement:create` | Membuat stock movement. |
| `inventory:request:read` | Melihat material requests. |
| `inventory:request:create` | Mengajukan material request. |
| `inventory:request:approve` | Menyetujui permintaan jika tersedia. |
| `inventory:report:read` | Melihat inventory reports. |
| `inventory:report:export` | Mengekspor report. |

**Penting:** Namespace tersebut adalah usulan. Sebelum implementasi, periksa permission catalog dan konvensi penamaan yang sudah digunakan.

## 12.4 Scope-Based Access

Setiap data harus mengikuti scope pengguna.

Contoh:

- Building scope.
- Warehouse scope.
- Location scope.

Gunakan scope resolver yang sudah tersedia.

Jangan hanya menyembunyikan tombol di frontend. Backend harus memvalidasi authorization dan scope pada setiap request.

## 12.5 UI Authorization Behavior

| Condition | UI Behavior |
|---|---|
| No read permission | Access denied / hide navigation. |
| Read only | Display data without mutation actions. |
| Create permission | Show relevant create action. |
| Update permission | Enable edit action. |
| Delete permission | Show delete action with confirmation. |
| Export permission | Show export action. |

Semua aksi harus diperiksa kembali oleh backend.

---

# 13. Shared UI Components

Gunakan kembali komponen yang telah tersedia sebelum membuat komponen baru.

Komponen yang direkomendasikan:

```text
components/
└── inventory/
    ├── overview/
    │   ├── InventoryKpiCards
    │   ├── StockHealthChart
    │   ├── InventoryInsights
    │   └── RecentMovements
    │
    ├── items/
    │   ├── ItemTable
    │   ├── ItemFilters
    │   ├── ItemForm
    │   ├── ItemDetail
    │   └── ItemStatusBadge
    │
    ├── stock/
    │   ├── StockLevelTable
    │   ├── StockSummary
    │   └── StockDetailDrawer
    │
    ├── warehouses/
    │   ├── WarehouseTable
    │   ├── WarehouseForm
    │   └── LocationTree
    │
    ├── movements/
    │   ├── MovementTable
    │   ├── MovementFilters
    │   ├── MovementForm
    │   └── MovementDetail
    │
    ├── requests/
    │   ├── MaterialRequestTable
    │   ├── MaterialRequestForm
    │   └── MaterialRequestDetail
    │
    ├── receiving/
    │   ├── ReceivingTable
    │   └── ReceivingForm
    │
    ├── reports/
    │   ├── InventoryReportFilters
    │   └── InventoryReportCharts
    │
    └── shared/
        ├── InventoryStatusBadge
        ├── InventoryEmptyState
        ├── InventoryTableToolbar
        └── InventoryConfirmationDialog
```

Struktur ini merupakan rekomendasi. Ikuti konvensi folder dan komponen existing apabila sudah ada.

## 13.1 Common Components

### Data Table

Fitur:

- Server-side pagination.
- Server-side sorting.
- Search and filtering.
- Column visibility jika dibutuhkan.
- Responsive behavior.
- Loading skeleton.
- Empty state.
- Error state.

### Status Badge

Gunakan semantic colors dan label konsisten.

### Confirmation Dialog

Wajib digunakan untuk tindakan yang memiliki dampak terhadap data atau transaksi.

### Drawer

Gunakan untuk quick inspection dan detail ringan.

### Toast

Gunakan untuk feedback:

- Success.
- Error.
- Warning.
- Information.

---

# 14. Interaction Design

## 14.1 Search and Filtering

- Search menggunakan debounce apabila sesuai.
- Filter dapat dikombinasikan.
- Filter state harus konsisten saat pagination berubah.
- Berikan tombol Clear Filters.
- Tampilkan active filter indicator.
- Hindari memuat seluruh data inventory ke client.

## 14.2 Form Interaction

- Validasi dilakukan di client dan server.
- Berikan error message yang spesifik.
- Disable submit selama proses berlangsung.
- Hindari double submission.
- Pertahankan input ketika terjadi validation error jika aman.
- Berikan feedback setelah proses berhasil.

## 14.3 Destructive Actions

Untuk delete, adjustment, dan transaksi sensitif:

- Gunakan confirmation dialog.
- Jelaskan dampak tindakan.
- Hindari tombol konfirmasi yang ambigu.
- Tampilkan hasil proses dari backend.
- Hormati aturan immutability transaksi historis.

## 14.4 Loading, Empty & Error States

Setiap halaman wajib memiliki:

**Loading state**
- Skeleton untuk KPI.
- Skeleton untuk table.
- Loading indicator pada form submission.

**Empty state**
- Penjelasan bahwa belum ada data.
- CTA hanya jika pengguna memiliki permission.

**Error state**
- Pesan yang mudah dipahami.
- Retry action jika relevan.
- Jangan menampilkan stack trace atau informasi sensitif.

**Access denied**
- Tampilkan informasi akses ditolak.
- Jangan membocorkan data yang tidak diizinkan.

---

# 15. Responsive Design

## 15.1 Desktop

Prioritas utama untuk penggunaan operasional.

- Full sidebar.
- Multi-column KPI cards.
- Data table lengkap.
- Filter toolbar horizontal.
- Detail drawer.

## 15.2 Tablet

- Sidebar dapat menggunakan collapsed mode.
- KPI menggunakan dua kolom.
- Filter dapat dipindahkan ke popover atau panel.
- Table mendukung horizontal scrolling.

## 15.3 Mobile

- Navigation menggunakan existing mobile navigation.
- KPI menggunakan satu atau dua kolom.
- Filter menggunakan drawer.
- Detail item menggunakan stacked layout.
- Action utama tetap mudah dijangkau.
- Hindari memaksakan semua kolom tabel pada layar kecil.

---

# 16. Accessibility

Implementasi harus memperhatikan:

- Semantic HTML.
- Accessible form labels.
- Keyboard navigation.
- Visible focus state.
- Sufficient color contrast.
- Accessible dialog behavior.
- Screen reader-friendly status labels.
- Tidak mengandalkan warna sebagai satu-satunya informasi.

Target desain: WCAG 2.1 AA sebagai pedoman.

---

# 17. Technical Implementation Guidelines

## 17.1 Existing Technology Stack

Project menggunakan:

- Next.js 16 App Router.
- React 19.
- TypeScript.
- Tailwind CSS 4.
- Prisma ORM 7.
- PostgreSQL.

Jangan mengganti stack yang sudah digunakan.

## 17.2 Next.js Architecture

Gunakan:

- Server Components untuk data-driven page yang tidak memerlukan interaksi client.
- Client Components hanya untuk interaksi yang memang memerlukannya.
- Server-side authorization sebelum mengembalikan data.
- Server-side pagination dan filtering untuk dataset besar.
- Shared components untuk konsistensi UI.

## 17.3 Prisma & Data Access

- Prisma hanya digunakan pada server-side layer.
- Jangan mengakses database secara langsung dari Client Components.
- Jangan membuat asumsi terhadap model atau field yang belum diperiksa.
- Hindari N+1 query.
- Gunakan transaksi database untuk operasi multi-step yang membutuhkan atomicity.
- Terapkan scope filtering pada query database.

## 17.4 Data Integrity

Pastikan:

- Stock calculation memiliki sumber data yang jelas.
- Movement records dapat ditelusuri.
- Quantity tidak menjadi negatif tanpa aturan eksplisit.
- Transaction references valid.
- Related Work Order menggunakan relasi yang sah.
- Concurrent stock updates ditangani dengan aman.
- Idempotency diterapkan untuk operasi yang berisiko duplikasi.
- Audit trail tersedia untuk perubahan penting.

## 17.5 Data Presentation

Jangan membuat:

- Dummy KPI untuk production.
- Fake stock movements.
- Fabricated warehouse data.
- Fake supplier information.
- Simulated approval status.
- Invented stock valuation.
- Fabricated consumption analytics.

Jika data belum tersedia, tampilkan empty state atau informasi bahwa data belum tersedia.

---

# 18. Security & Audit Considerations

Inventory merupakan modul yang memengaruhi catatan operasional.

Perhatikan:

1. Authorization pada setiap endpoint.
2. Scope-based filtering.
3. Input validation.
4. Protection terhadap mass assignment.
5. Prevention of unauthorized stock updates.
6. Transaction consistency.
7. Audit logging.
8. Protection terhadap duplicate submissions.
9. Validation atas relasi Work Order.
10. Proper error handling.

Jangan mengandalkan frontend untuk menjamin keamanan transaksi.

---

# 19. UI Acceptance Criteria

## 19.1 General

- [ ] Inventory menggunakan existing application shell.
- [ ] Navigation mengikuti permission.
- [ ] Design konsisten dengan Engineer.PU.
- [ ] Responsive layout tersedia.
- [ ] Loading, empty, dan error states tersedia.
- [ ] Semua action memiliki behavior yang jelas.

## 19.2 Inventory Overview

- [ ] KPI menggunakan data aktual.
- [ ] Stock health menampilkan status yang valid.
- [ ] Operational attention mengikuti scope.
- [ ] Recent movements dapat dibuka ke detail.

## 19.3 Item Catalog

- [ ] Search berjalan.
- [ ] Filter dapat dikombinasikan.
- [ ] Pagination berjalan.
- [ ] Detail item tersedia.
- [ ] Form mengikuti schema.
- [ ] Validasi client dan server tersedia.

## 19.4 Stock Levels

- [ ] Kuantitas berasal dari sumber data yang valid.
- [ ] Warehouse dan location filter bekerja.
- [ ] Reserved dan available hanya muncul jika didukung.
- [ ] Stock status mengikuti kebijakan sistem.

## 19.5 Warehouses & Locations

- [ ] Struktur warehouse mengikuti database.
- [ ] Location dapat ditelusuri.
- [ ] Akses mengikuti scope.
- [ ] CRUD hanya tersedia jika didukung permission dan backend.

## 19.6 Stock Movements

- [ ] Movement history tersedia.
- [ ] Filter bekerja.
- [ ] Detail transaksi dapat ditelusuri.
- [ ] Transaction safety diterapkan.
- [ ] Riwayat tidak dapat dimodifikasi melalui UI secara tidak sah.

## 19.7 Material Requests

- [ ] Request dapat ditelusuri.
- [ ] Work Order reference valid.
- [ ] Status mengikuti backend.
- [ ] Fulfillment tercatat dengan benar.

## 19.8 Reports

- [ ] Report menggunakan data aktual.
- [ ] Filter mengikuti scope.
- [ ] Chart memiliki sumber data valid.
- [ ] Export mengikuti permission.

---

# 20. Recommended Implementation Sequence

Implementasi sebaiknya dilakukan bertahap agar tidak mengganggu modul existing.

| Phase | Task | Priority |
|---|---|---|
| 1 | Repository, schema, permission, and architecture audit | Critical |
| 2 | Inventory navigation and application integration | High |
| 3 | Inventory Overview | High |
| 4 | Item Catalog | High |
| 5 | Stock Levels | High |
| 6 | Warehouses & Locations | High |
| 7 | Stock Movements | Critical |
| 8 | Material Requests & Work Order Integration | Critical |
| 9 | Receiving & Replenishment | Medium |
| 10 | Inventory Reports | Medium |
| 11 | Responsive and accessibility refinement | High |
| 12 | Security, regression, and acceptance testing | Critical |

Urutan implementasi dapat disesuaikan dengan kondisi backend dan dependency antarmodul.

---

# 21. Instructions for AI Coding Agent

Ketika mengimplementasikan dokumen ini, ikuti instruksi berikut:

## Before Coding

1. Inspect seluruh struktur repository.
2. Inspect Prisma schema dan migration.
3. Inspect Inventory-related models dan services.
4. Inspect Work Order integration.
5. Inspect existing Authentication Engine.
6. Inspect existing Authorization Engine.
7. Inspect permission catalog.
8. Inspect scope resolver.
9. Inspect application shell dan design system.
10. Identifikasi fitur yang sudah tersedia dan yang belum tersedia.

## During Implementation

- Preserve existing architecture.
- Reuse existing components.
- Reuse existing permission mechanisms.
- Reuse existing data access patterns.
- Follow established naming conventions.
- Avoid unnecessary dependencies.
- Avoid destructive migrations.
- Do not duplicate existing functionality.
- Do not introduce fake production data.
- Do not bypass server-side authorization.
- Do not modify unrelated modules.

## Before Completing

1. Verify all routes.
2. Verify all interactive actions.
3. Verify role and scope behavior.
4. Verify database query filtering.
5. Verify stock calculation consistency.
6. Verify transaction integrity.
7. Verify Work Order integration.
8. Verify loading, empty, and error states.
9. Run lint and TypeScript checks.
10. Run relevant tests.
11. Report incomplete capabilities explicitly.

---

# 22. Final Design Direction

Inventory Management harus terlihat dan terasa sebagai bagian integral dari Engineer.PU, bukan aplikasi terpisah.

Prioritas desain:

1. **Operational clarity** — kondisi persediaan dapat dipahami dengan cepat.
2. **Data reliability** — informasi stok merepresentasikan data backend.
3. **Transaction traceability** — setiap perubahan stok dapat ditelusuri.
4. **Workflow integration** — material terhubung dengan proses maintenance dan Work Order.
5. **Permission-aware experience** — pengguna hanya melihat tindakan yang dapat dilakukan.
6. **Professional consistency** — seluruh halaman menggunakan visual language yang sama.

Dokumen ini menjadi acuan UI/UX untuk Inventory Management. Keputusan implementasi final harus mengikuti hasil audit repository, database schema, authorization architecture, dan workflow bisnis yang telah tersedia.

