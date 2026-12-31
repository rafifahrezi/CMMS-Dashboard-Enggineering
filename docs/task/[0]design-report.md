# Report & Analytics Management — UI/UX Design Specification

**Project:** Engineer.PU — CMMS Dashboard  
**Module:** Report & Analytics Management  
**Document:** `design-report.md`  
**Version:** 1.0  
**Status:** Design Specification  
**Design Direction:** Professional Enterprise / Industrial Intelligence Dashboard

---

# 1. Design Overview

## 1.1 Purpose

Report & Analytics Management merupakan pusat pelaporan, monitoring KPI, analisis performa maintenance, evaluasi reliability aset, biaya operasional, dan pengambilan keputusan berbasis data pada Engineer.PU.

Modul ini berfungsi sebagai analytical layer, bukan pengganti modul operasional. Work Order, Maintenance, Asset, dan Inventory Management tetap menjadi sumber data operasional yang authoritative.

Antarmuka harus mengutamakan:

- Executive visibility: memahami performa organisasi secara cepat.
- Operational intelligence: mengidentifikasi backlog, downtime, dan penyimpangan performa.
- Data accuracy: setiap KPI memiliki definisi dan sumber data yang valid.
- Analytical usability: mendukung filtering, comparison, dan drill-down.
- Traceability: angka agregat dapat ditelusuri ke record sumber.
- Access control: seluruh laporan mengikuti authorized user scope.
- Actionability: insight membantu pengguna menentukan tindakan operasional berikutnya.

## 1.2 Design Principles

| Principle | Description |
|---|---|
| Clarity | KPI, satuan, periode, dan konteks mudah dipahami. |
| Consistency | Formula dan komponen konsisten di seluruh laporan. |
| Accuracy | Tidak menghasilkan angka yang tidak didukung database. |
| Traceability | Agregasi dapat ditelusuri ke sumber data. |
| Progressive disclosure | Ringkasan ditampilkan sebelum detail. |
| Comparability | Perbandingan menggunakan periode dan definisi yang setara. |
| Security | Data, filter, drill-down, dan export mengikuti authorization. |
| Scalability | Mendukung dataset besar tanpa membebani browser. |

## 1.3 Design Constraints

Sebelum implementasi, periksa:

1. Existing repository structure, Prisma schema, dan migration history.
2. Work Order, Maintenance, Asset, Inventory, dan user-related models.
3. Failure events, downtime, operating hours, repair duration, dan cost records.
4. Existing Authentication & Authorization Engine.
5. Permission catalog, RBAC, ABAC, dan scope resolver.
6. Existing application shell, navigation, design tokens, dan chart library.
7. Existing reporting services, export infrastructure, storage, dan background jobs.
8. Existing timezone, currency, date formatting, dan status conventions.

Jangan membuat ulang authentication, authorization, sidebar, header, atau application shell.

Seluruh fitur merupakan target desain. Capability yang belum didukung harus dilaporkan sebagai gap, bukan disimulasikan sebagai fitur yang berfungsi.

---

# 2. Information Architecture

## 2.1 Report Navigation

| Submodule | Purpose |
|---|---|
| Reports Overview | Executive summary dan operational insights. |
| Work Order Reports | Work order performance dan completion analysis. |
| Maintenance Reports | Preventive, corrective, dan breakdown maintenance. |
| Asset Reliability Reports | MTBF, MTTR, availability, dan downtime. |
| Inventory Reports | Stock movement, consumption, dan stock availability. |
| Cost Analysis | Maintenance cost dan operational expenditure. |
| Technician Performance | Productivity dan workload analysis. |
| Report Builder | Configurable reports. |
| Export History | Monitoring report export. |
| Scheduled Reports | Automated report generation. |

## 2.2 Recommended Navigation Hierarchy

```text
Report & Analytics
├── Overview
├── Work Order Reports
│   ├── Completion Analysis
│   ├── Backlog Analysis
│   └── Work Order Trends
├── Maintenance Reports
│   ├── Preventive Maintenance
│   ├── Corrective & Breakdown
│   └── Schedule Compliance
├── Asset Reliability Reports
│   ├── Reliability Metrics
│   ├── Downtime Analysis
│   └── Asset Comparison
├── Inventory Reports
│   ├── Stock Availability
│   ├── Stock Movements
│   └── Material Consumption
├── Cost Analysis
├── Technician Performance
├── Report Builder
│   ├── Saved Reports
│   ├── Create Report
│   └── Report Preview
├── Export History
└── Scheduled Reports
```

Gunakan existing navigation pattern. Jangan menambah sidebar kedua yang bersaing dengan application shell. Subhalaman dapat menggunakan tabs jika sesuai dengan pola existing.

Navigation visibility harus berdasarkan permission dan capability yang tersedia.

---

# 3. Global UI Design System

## 3.1 Visual Direction

- Clean enterprise dashboard.
- Industrial intelligence and executive reporting aesthetic.
- Neutral background, subtle borders, minimal shadows.
- Strong visual hierarchy dan compact data tables.
- Konsistensi warna chart antarhalaman.
- High information density without visual clutter.
- Hindari gradient berlebihan, chart 3D, dekorasi yang mengganggu data, dan animasi berlebihan.

## 3.2 Color System

Prioritaskan existing design tokens.

| Token | Suggested Color | Usage |
|---|---|---|
| Primary | Blue | Primary actions, selected filters, main data series. |
| Success | Green | Target achieved, favorable performance. |
| Warning | Amber | At-risk performance, overdue attention. |
| Danger | Red | Critical deviation, failed export. |
| Info | Cyan | Secondary series, informational states. |
| Neutral | Slate | Text, borders, missing data, backgrounds. |

Warna status harus mengikuti makna KPI. Penurunan MTTR dapat berarti perbaikan, sedangkan penurunan availability dapat berarti memburuk.

Jangan mewarnai seluruh kenaikan sebagai hijau. Jangan menggunakan status target apabila target resmi belum tersedia.

## 3.3 Typography

| Element | Recommended Style |
|---|---|
| Page title | 24–28px, semibold |
| Section title | 16–18px, semibold |
| Card title | 13–14px, medium |
| KPI value | 28–32px, semibold |
| Body and table | 13–14px |
| Metadata | 12px, muted |

Gunakan tabular numbers untuk KPI dan kolom numerik. Ratakan angka ke kanan pada tabel.

## 3.4 Spacing and Layout

- Desktop page padding: 24px.
- Section gap: 24px.
- Card gap: 16px.
- Card padding: 20–24px.
- Table cell padding: 12–16px.
- Form field gap: 16px.
- Recommended dashboard grid: 12 columns.

Seluruh ukuran merupakan rekomendasi dan tunduk pada existing design system.

## 3.5 Chart Design Standards

| Data Type | Recommended Visualization |
|---|---|
| Time-series trend | Line chart |
| Category comparison | Horizontal or vertical bar |
| Status composition | Stacked bar |
| Small category proportions | Donut chart |
| Cost breakdown | Stacked bar or horizontal bar |
| Target comparison | Bullet chart or bar with target marker |
| Detailed evidence | Data table |

Setiap chart wajib memiliki title, unit, period, legend bila diperlukan, accessible tooltip, loading state, empty state, dan akses ke data tabular.

Gunakan zero baseline untuk bar chart. Jangan menghubungkan missing data seolah-olah merupakan observasi valid. Jangan menggunakan dual-axis yang menyesatkan atau chart yang tidak memiliki makna analitis.

---

# 4. Reports Overview

## 4.1 Purpose

Reports Overview menyediakan executive summary dan operational insights lintas modul dalam authorized scope.

Pengguna harus dapat mengetahui:

- Work order completion dan backlog.
- Preventive maintenance compliance.
- Asset reliability dan downtime.
- Maintenance expenditure.
- Material availability.
- Area operasional yang memerlukan perhatian.

## 4.2 Page Layout

```text
Reports Overview
├── Page Header
│   ├── Breadcrumb
│   ├── Title & Description
│   ├── Data As Of
│   └── Export Report
├── Global Filter Bar
│   ├── Date Range
│   ├── Site / Building
│   ├── Group By
│   └── More Filters
├── KPI Summary
│   ├── WO Completion Rate
│   ├── Outstanding Backlog
│   ├── PM Compliance
│   ├── Asset Availability
│   ├── MTBF
│   ├── MTTR
│   ├── Maintenance Cost
│   └── Schedule Compliance
├── Performance Trends
│   ├── Work Order Trend (8 columns)
│   └── Maintenance Type Breakdown (4 columns)
├── Reliability & Cost
│   ├── Asset Downtime (6 columns)
│   └── Maintenance Cost Trend (6 columns)
├── Operational Attention
│   ├── Overdue Work Orders
│   ├── Missed Preventive Maintenance
│   └── Critical Inventory / Reliability Exceptions
└── Detailed Performance Summary
```

KPI yang belum dapat dihitung tidak boleh diberi nilai dummy. Prioritaskan KPI yang benar-benar didukung dan gunakan layout adaptif.

## 4.3 KPI Card Anatomy

Setiap KPI card dapat menampilkan:

- Metric label.
- Actual value dan unit.
- Selected period atau snapshot timestamp.
- Comparison period jika tersedia.
- Absolute atau percentage-point change yang sesuai.
- Target indicator jika target valid tersedia.
- Metric definition melalui tooltip.
- Drill-down action menuju report terkait.

Contoh struktur visual:

```text
┌──────────────────────────────────┐
│ PM Compliance               (i)  │
│ {actual_value}%                  │
│ {completed_on_time} / {due}      │
│ {comparison_if_available}        │
│ View maintenance report       →  │
└──────────────────────────────────┘
```

Placeholder hanya menjelaskan struktur desain, bukan data produksi.

## 4.4 Operational Attention

Tampilkan exception berdasarkan aturan bisnis yang valid.

| Column | Description |
|---|---|
| Issue | Jenis penyimpangan operasional. |
| Entity | Work order, asset, schedule, atau item. |
| Building | Lokasi terkait. |
| Actual | Nilai atau kondisi aktual. |
| Threshold | Target resmi jika tersedia. |
| Status | Severity berdasarkan aturan yang valid. |
| Action | View source record. |

Jangan membuat AI-generated insight atau severity score tanpa sumber dan aturan yang dapat diverifikasi.

---

# 5. Centralized KPI & Metrics

## 5.1 KPI Registry

Gunakan centralized KPI calculation pada server-side analytical layer. Formula tidak boleh diduplikasi di setiap page, chart, dan export.

| KPI | Formula | Unit | Required Data |
|---|---|---|---|
| MTBF | Operating time / Number of failures | Hours | Operating time, failure events |
| MTTR | Total repair time / Number of repairs | Hours | Repair duration, repair records |
| Asset Availability | Uptime / Total observed time × 100% | % | Uptime, observation period |
| PM Compliance | PM completed on time / PM due × 100% | % | Due dates, completion timestamps |
| WO Completion Rate | Completed WO / Total WO dalam cohort × 100% | % | WO cohort, status, completion |
| Backlog | Total outstanding work orders | Count | WO status, snapshot time |
| Maintenance Cost | Labor + material + external cost | Currency | Valid cost records |
| Schedule Compliance | On-time scheduled jobs / Scheduled jobs due × 100% | % | Schedule and completion records |
| Planned Maintenance Ratio | Planned maintenance hours / Total maintenance hours × 100% | % | Maintenance classification, hours |
| Inventory Turnover | Material consumption cost / Average inventory value | Times | Consumption cost, inventory valuation |

## 5.2 Metric Definition Contract

Setiap metric harus mendokumentasikan:

- Metric identifier dan display name.
- Formula version.
- Source models dan required fields.
- Numerator dan denominator.
- Unit dan precision.
- Date field, reporting period, timezone.
- Cohort definition dan inclusion/exclusion rules.
- Aggregation method.
- Data completeness requirements.
- Target dan comparison rules jika tersedia.
- Authorization requirements.
- Drill-down source.

## 5.3 Calculation Rules

- Handle division by zero: tampilkan N/A jika denominator nol.
- Distinguish missing data from valid zero values.
- Standardize calculation periods dan timezone.
- Prevent duplicate records dan double counting akibat relational joins.
- Hitung rasio agregat dari numerator dan denominator yang relevan, bukan rata-rata persentase tanpa pembobotan.
- Jangan mengasumsikan operating time sama dengan calendar time.
- Jangan mengasumsikan seluruh Work Order merupakan failure event.
- Jangan mengasumsikan WO open-to-close duration sama dengan active repair time.
- Jangan menggunakan current stock sebagai historical average inventory value tanpa metodologi valid.
- Jangan menganggap biaya yang belum dicatat bernilai nol.
- Gunakan original due date atau approved revised due date sesuai kebijakan yang terdokumentasi.
- Pastikan overview, detail, dan export menggunakan definisi KPI yang sama.

## 5.4 Temporal Semantics

Bedakan:

- Period-based metric: aktivitas dalam periode terpilih.
- Cohort-based metric: kelompok record dengan kriteria waktu yang konsisten.
- Snapshot metric: kondisi pada suatu waktu, misalnya backlog.
- Historical metric: membutuhkan histori status atau event yang memadai.

Jika historical snapshot tidak tersedia, tampilkan current snapshot dengan label waktu aktual, bukan merekonstruksi histori dari status terkini.

## 5.5 Data Availability States

| State | UI Presentation |
|---|---|
| Valid zero | 0 dengan unit yang sesuai. |
| Valid value | Nilai aktual. |
| Undefined ratio | N/A — denominator is zero. |
| Missing source data | Data unavailable. |
| Partial data | Partial data dengan penjelasan coverage. |
| Unsupported metric | Tidak diaktifkan; dokumentasikan gap. |
| Query error | Unable to load metric, dengan retry. |

Jangan menyamakan error, missing data, dan zero.

---

# 6. Global Report Filters

## 6.1 Filter Architecture

| Filter | Behavior |
|---|---|
| Date Range | Preset dan custom date range. |
| Site / Facility | Authorized site options. |
| Building / Location | Cascading filter berdasarkan scope. |
| Department | Authorized department options. |
| Asset Category | Filter kategori aset. |
| Asset | Searchable authorized asset selector. |
| Maintenance Type | Existing maintenance classification. |
| Work Order Status | Existing WO status. |
| Priority | Existing priority values. |
| Technician | Authorized technician options. |
| Cost Center | Jika didukung cost model. |
| Group By | Daily, weekly, monthly, quarterly, yearly. |

## 6.2 Filter Toolbar

Desktop: tampilkan date range, building, grouping, dan More Filters.

Advanced filters menggunakan popover atau drawer sesuai existing pattern. Tampilkan active filter chips, Apply Filters, dan Reset Filters.

Mobile: gunakan compact toolbar dan filter drawer.

## 6.3 Filter Behavior

- Filter options berasal dari authorized dataset.
- Cascading selections harus divalidasi ulang saat parent berubah.
- Filter yang tidak relevan pada suatu report tidak boleh diterapkan diam-diam.
- Pertahankan filter yang kompatibel saat berpindah report.
- Reset pagination saat filter berubah.
- Gunakan URL search params jika sesuai existing architecture dan tidak membocorkan informasi sensitif.
- Validate date ranges, IDs, grouping, dan allowed combinations pada server.
- Gunakan timezone organisasi atau konfigurasi existing.
- Tampilkan applied filters pada dashboard, preview, dan export.
- Batalkan atau abaikan response lama ketika filter baru telah diterapkan.

Default periode yang diusulkan: bulan berjalan. Gunakan existing default apabila sudah ditetapkan.

---

# 7. Work Order Reports

## 7.1 Purpose

Menganalisis completion performance, workload, backlog, dan ketepatan penyelesaian Work Order.

## 7.2 KPI Summary

- Total Work Orders dalam cohort.
- Completed Work Orders.
- WO Completion Rate.
- Outstanding Backlog.
- Overdue Work Orders.
- Average Completion Duration jika tersedia.

## 7.3 Visualizations

| Chart | Type |
|---|---|
| Created vs Completed WO | Grouped bar or line |
| Work Order Status | Stacked bar |
| Priority Distribution | Horizontal bar |
| Backlog Aging | Horizontal bar |
| Completion by Building | Bar chart |

Backlog aging buckets merupakan kebijakan yang perlu dikonfirmasi. Jangan mengasumsikan SLA atau overdue threshold tanpa due date dan aturan yang valid.

## 7.4 Detail Table

| Column | Description |
|---|---|
| WO Reference | Work order identifier. |
| Title | Work description. |
| Asset | Related asset. |
| Building | Authorized location. |
| Priority | Existing priority. |
| Status | Existing lifecycle status. |
| Assigned To | Authorized assignee. |
| Created At | Creation timestamp. |
| Due Date | Valid due date. |
| Completed At | Completion timestamp. |
| Duration | Documented duration definition. |

Klik chart segment atau KPI untuk membuka filtered detail records. Klik row untuk menuju existing Work Order detail.

Jangan mengubah status Work Order dari halaman analytics.

---

# 8. Maintenance Reports

## 8.1 Purpose

Mengevaluasi preventive, corrective, dan breakdown maintenance serta efektivitas planning dan scheduling.

## 8.2 Page Layout

- Global filters.
- KPI summary.
- Maintenance type distribution.
- PM compliance trend.
- Schedule compliance trend.
- Planned vs unplanned maintenance hours.
- Missed maintenance table.
- Source record drill-down.

## 8.3 KPI Summary

- PM Due.
- PM Completed On Time.
- PM Compliance.
- Schedule Compliance.
- Planned Maintenance Ratio.
- Corrective / Breakdown Count.

## 8.4 Visualizations

| Chart | Type |
|---|---|
| PM Due vs Completed On Time | Grouped bar |
| PM Compliance Trend | Line |
| Maintenance Type Breakdown | Stacked bar |
| Planned vs Unplanned Hours | Stacked bar |
| Compliance by Building | Horizontal bar |

## 8.5 Detail Table

Columns: schedule reference, maintenance plan, asset, maintenance type, original due date, revised due date jika tersedia, completion date, related WO, compliance status.

Maintenance Management tetap authoritative untuk planning dan scheduling. Work Order Management tetap authoritative untuk execution history.

Jangan menghitung schedule dan generated WO sebagai dua pekerjaan yang berbeda dalam metrik yang sama.

---

# 9. Asset Reliability Reports

## 9.1 Purpose

Menganalisis reliability, maintainability, availability, dan downtime aset berdasarkan catatan yang dapat diverifikasi.

## 9.2 KPI Summary

- MTBF.
- MTTR.
- Asset Availability.
- Total Downtime.
- Failure Count.
- Assets Below Reliability Target, jika target tersedia.

## 9.3 Visualizations

| Chart | Type |
|---|---|
| MTBF Trend | Line |
| MTTR Trend | Line |
| Availability Trend | Line |
| Downtime by Asset | Horizontal bar |
| Failure Count by Category | Bar |
| Reliability Comparison | Data table with in-cell bars |

Gunakan panel terpisah untuk metrik yang memiliki satuan berbeda.

## 9.4 Asset Reliability Table

| Column | Description |
|---|---|
| Asset Code | Existing asset identifier. |
| Asset Name | Asset description. |
| Building | Asset location. |
| Operating Time | Valid observed operating time. |
| Failures | Qualified failure events. |
| MTBF | Calculated metric. |
| MTTR | Calculated metric. |
| Downtime | Valid downtime duration. |
| Availability | Calculated percentage. |
| Data Coverage | Completeness indicator. |

## 9.5 Asset Drill-down

Tampilkan asset identity, selected period, reliability metrics, failure history, downtime intervals, related Work Orders, dan data limitations.

Jangan mengarang sensor data, telemetry, failure classification, atau predictive maintenance score.

---

# 10. Inventory Reports

## 10.1 Purpose

Menyediakan analytical view atas stock availability, stock movements, material consumption, dan inventory turnover jika valuation data tersedia.

## 10.2 KPI Summary

- Active Items.
- Low Stock Items.
- Out-of-Stock Items.
- Material Consumption Cost.
- Inventory Turnover jika dapat dihitung.
- Stock Movement Count.

## 10.3 Visualizations

| Chart | Type |
|---|---|
| Stock Health | Stacked bar or donut |
| Stock Movement Trend | Grouped bar |
| Material Consumption Trend | Line or bar |
| Most Consumed Items | Horizontal bar |
| Stock Availability by Warehouse | Bar |

Jangan menjumlahkan kuantitas dengan unit yang tidak kompatibel. Pisahkan berdasarkan unit, item, atau gunakan nilai biaya yang valid.

## 10.4 Detail Table

Columns: item code, item name, category, warehouse, unit, on-hand, available jika didukung, minimum stock, consumption quantity, consumption cost jika tersedia.

Inventory Management tetap authoritative untuk transaksi stok. Gunakan existing Inventory Reports service jika sudah tersedia, bukan membuat formula dan data source kedua.

Report & Analytics tidak boleh membuat stock receipt, issue, transfer, atau adjustment.

---

# 11. Cost Analysis

## 11.1 Purpose

Menganalisis maintenance cost dan operational expenditure berdasarkan biaya yang benar-benar tercatat.

## 11.2 KPI Summary

- Total Maintenance Cost.
- Labor Cost.
- Material Cost.
- External Cost.
- Cost per Completed WO jika definisinya valid.
- Budget Variance jika budget tersedia.

## 11.3 Visualizations

| Chart | Type |
|---|---|
| Maintenance Cost Trend | Line or stacked bar |
| Cost Breakdown | Horizontal bar |
| Cost by Building | Bar |
| Cost by Asset Category | Bar |
| Planned vs Actual Budget | Grouped bar, if supported |

## 11.4 Cost Detail Table

Columns: cost reference, date, building, asset, WO reference, cost category, quantity jika relevan, unit cost, amount, currency, cost center jika tersedia.

## 11.5 Cost Integrity

- Gunakan authoritative cost records.
- Hindari double counting material issue dan WO material cost.
- Jangan menganggap estimasi sebagai actual expenditure.
- Jangan menjumlahkan currency berbeda tanpa conversion policy.
- Gunakan precision sesuai monetary data model.
- Tampilkan partial cost apabila salah satu komponen belum tercatat.
- Cost fields dan export mengikuti field-level permission jika tersedia.

Jangan membuat procurement, accounting, payroll, atau budgeting module baru sebagai bagian dari report UI.

---

# 12. Technician Performance

## 12.1 Purpose

Menyediakan workload analysis dan productivity indicators yang membantu supervisor memahami distribusi pekerjaan.

## 12.2 KPI Summary

- Assigned Work Orders.
- Completed Work Orders.
- Outstanding Assignments.
- Overdue Assignments.
- Recorded Maintenance Hours.
- Average Completion Duration jika valid.

## 12.3 Visualizations

| Chart | Type |
|---|---|
| Assigned vs Completed | Grouped bar |
| Workload by Technician | Horizontal stacked bar |
| Completion Trend | Line |
| Workload by Maintenance Type | Stacked bar |

## 12.4 Performance Table

Columns: technician, department, assigned WO, completed WO, outstanding WO, overdue WO, recorded hours, completion rate, data coverage.

## 12.5 Interpretation Rules

- Bedakan individual assignment dan team assignment.
- Dokumentasikan attribution rule untuk WO dengan banyak teknisi.
- Jangan menghitung satu WO berkali-kali pada organizational total.
- Pertimbangkan complexity, priority, dan assignment context.
- Jangan menganggap jumlah WO selesai sebagai ukuran tunggal produktivitas.
- Jangan menghitung utilization tanpa data jam kerja yang tersedia.
- Jangan membuat arbitrary performance score atau ranking karyawan.
- Technician identity dan detail hanya tersedia bagi pengguna yang berwenang.

---

# 13. Report Builder

## 13.1 Purpose

Memungkinkan pengguna membuat configurable reports dari approved datasets, dimensions, metrics, dan filters.

## 13.2 Saved Reports Page

Header: Saved Reports, description, Create Report action.

Table columns: report name, dataset, owner, visibility jika didukung, updated at, last generated, actions.

Actions: View, Edit, Duplicate, Export, Delete sesuai permission dan capability.

## 13.3 Builder Workspace

```text
Report Builder
├── Header: Report Name / Save / Preview / Export
├── Configuration Panel (4 columns)
│   ├── Data Source
│   ├── Dimensions
│   ├── Metrics
│   ├── Filters
│   ├── Grouping & Sorting
│   └── Visualization Type
└── Preview Workspace (8 columns)
    ├── Applied Configuration
    ├── KPI / Chart Preview
    ├── Preview Data Table
    └── Data Limitations
```

## 13.4 Configuration Fields

| Field | Behavior |
|---|---|
| Report Name | Required for saving. |
| Dataset | Approved report dataset. |
| Dimensions | Allowlisted fields. |
| Metrics | Centralized KPI registry. |
| Filters | Authorized filter options. |
| Grouping | Compatible grouping options. |
| Sorting | Allowed fields and directions. |
| Visualization | Compatible chart types. |
| Description | Optional metadata. |

## 13.5 Interaction Flow

Select Dataset → Configure Dimensions & Metrics → Apply Filters → Validate Configuration → Generate Preview → Save / Export.

- Preview menggunakan data aktual dan row limit yang jelas.
- Tampilkan invalid metric/dimension combinations.
- Bedakan unsaved changes dari saved configuration.
- Report definition tidak memberikan akses tambahan terhadap source records.
- Jangan mengizinkan arbitrary SQL, raw Prisma queries, atau unrestricted field selection.
- Validasi seluruh configuration pada server.
- Report sharing hanya diaktifkan jika authorization model mendukungnya.

Jika persistence untuk saved reports belum tersedia, laporkan sebagai dependency. Jangan membuat tombol Save yang hanya menampilkan success toast tanpa menyimpan data.

---

# 14. Report Export

## 14.1 Supported Formats

Target: CSV, Excel (.xlsx), PDF, dan print-friendly report.

Gunakan existing export library dan infrastructure. Format yang belum diimplementasikan tidak boleh ditampilkan sebagai fungsi aktif.

## 14.2 Export Dialog

- Report name.
- Selected format.
- Applied filters.
- Authorized scope summary.
- Export content: summary, detail, atau keduanya jika didukung.
- Estimated record count jika tersedia.
- Generate Export action.

Default export mencakup seluruh hasil yang memenuhi filter dan scope, bukan hanya halaman pagination yang sedang terlihat. Jika mendukung selected rows, labeli secara eksplisit.

## 14.3 Export Document Structure

- Report title.
- Generated date and timezone.
- Generated by.
- Applied filters.
- Authorized data scope.
- Metric definitions dan units.
- Summary metrics.
- Data tables.
- Data limitations.
- Export reference.

Export status, audit trail, dan expiration metadata dicatat pada export record; tampilkan pada dokumen jika relevan.

## 14.4 Format-Specific Design

| Format | Requirement |
|---|---|
| CSV | Consistent headers, encoding, safe spreadsheet values, metadata melalui mekanisme yang terdokumentasi. |
| Excel | Typed numeric cells, clear headers, summary and metadata sheets jika sesuai. |
| PDF | Professional page layout, repeated table headers, page numbers, readable charts. |
| Print | Hide sidebar and interactive controls, preserve filters and report context. |

## 14.5 Large Export Behavior

Gunakan streaming atau background processing sesuai existing infrastructure.

- Tampilkan generating state.
- Hindari duplicate submissions.
- Jangan menampilkan progress percentage yang tidak diketahui.
- Berikan akses ke Export History jika tersedia.
- Tangani failed, expired, dan unauthorized downloads.
- Revalidate authorization saat generate dan download.
- Jangan menggunakan public permanent file URLs untuk protected reports.
- Terapkan file expiration policy sesuai storage configuration.

---

# 15. Export History

## 15.1 Purpose

Memantau report generation, download availability, dan audit trail.

## 15.2 Page Layout

- Header and description.
- Status summary jika bermanfaat.
- Search and filter toolbar.
- Export history table.
- Export detail drawer.

## 15.3 Table Columns

| Column | Description |
|---|---|
| Export Reference | Unique export identifier. |
| Report Name | Report title. |
| Format | CSV, XLSX, PDF, or supported format. |
| Requested By | Authorized requester information. |
| Requested At | Request timestamp. |
| Generated At | Completion timestamp. |
| Status | Existing export lifecycle status. |
| Expires At | File expiration if applicable. |
| Actions | View, download, retry if permitted. |

## 15.4 Export Status

Proposed statuses: Queued, Processing, Completed, Failed, Expired, Cancelled.

Map ke existing backend state machine. Jangan menambahkan status tanpa implementasi backend.

## 15.5 Export Detail

Tampilkan report definition, applied filters, authorized scope, timestamps, file metadata, failure reason yang aman, dan audit events.

Jangan menyediakan download apabila permission telah dicabut atau file telah kedaluwarsa.

---

# 16. Scheduled Reports

## 16.1 Purpose

Mengelola automated report generation menggunakan scheduling infrastructure yang tersedia.

## 16.2 Schedule List

Columns: schedule name, report, frequency, timezone, next run, last run, last result, status, actions.

Actions: Create Schedule, Edit, Pause, Resume, Run Now, Delete hanya jika didukung dan diizinkan.

## 16.3 Create / Edit Schedule

| Field | Description |
|---|---|
| Schedule Name | Human-readable identifier. |
| Report Definition | Authorized saved report or approved template. |
| Frequency | Daily, weekly, monthly, quarterly, yearly if supported. |
| Run Time | Local execution time. |
| Timezone | Explicit timezone. |
| Reporting Window | Relative reporting period. |
| Output Format | Supported export format. |
| Delivery Method | Existing authorized delivery mechanism, if available. |
| Recipients | Validated authorized recipients, if supported. |
| Status | Active or paused according to backend. |

## 16.4 Schedule Detail

- Schedule configuration.
- Next execution.
- Last execution.
- Run history.
- Generated exports.
- Failure information.
- Audit history.

## 16.5 Scheduling Safety

- Revalidate owner and recipient authorization at execution and delivery.
- Prevent duplicate execution for the same scheduled occurrence.
- Document timezone and daylight-saving behavior.
- Do not silently expand scope after role changes.
- Pause or fail safely when required access is revoked.
- Distinguish scheduled generation from successful delivery.
- Do not simulate a scheduler using browser timers.
- Do not add email delivery, queue services, or cron infrastructure without approval if absent.

---

# 17. Role-Based Interface & Authorization

## 17.1 Principle

Gunakan existing Authentication & Authorization Engine, RBAC, ABAC, dan Scope-Based Access Control.

Periksa role ADMIN, CHIEF, BUILDING_MANAGER, SUPERVISOR, dan TECHNICIAN sesuai repository. Jangan menetapkan hak akses berdasarkan nama role semata.

## 17.2 Proposed Permission Mapping

| Permission Candidate | Purpose |
|---|---|
| `reports:read` | Access report overview. |
| `reports:work-order:read` | Work order analytics. |
| `reports:maintenance:read` | Maintenance analytics. |
| `reports:asset:read` | Asset reliability analytics. |
| `reports:inventory:read` | Inventory analytics. |
| `reports:cost:read` | Cost analysis. |
| `reports:technician:read` | Technician performance. |
| `reports:builder:read` | View saved report definitions. |
| `reports:builder:create` | Create report definitions. |
| `reports:builder:update` | Edit report definitions. |
| `reports:builder:delete` | Delete report definitions. |
| `reports:export` | Generate authorized export. |
| `reports:export-history:read` | View authorized export history. |
| `reports:schedule:read` | View schedules. |
| `reports:schedule:manage` | Manage scheduled reports. |

Namespace ini hanya rekomendasi. Gunakan permission catalog existing dan jangan membuat authorization engine paralel.

## 17.3 Scope Enforcement

- Apply scope constraints sebelum aggregation, bukan setelah hasil dihitung.
- Effective scope merupakan intersection antara authorized scope dan requested filters.
- Filter options, KPI, chart, tooltip, drill-down, export, dan scheduled report harus konsisten.
- Validasi source-module permissions dan sensitive fields.
- Jangan membocorkan unauthorized data melalui total count, filter options, cache, atau error messages.
- Cache keys harus memperhitungkan effective scope, permission context, filters, dan formula version.
- Default deny ketika scope tidak dapat ditentukan.

## 17.4 UI Behavior

| Condition | UI Behavior |
|---|---|
| No read access | Hide navigation or access denied. |
| Read only | View authorized reports. |
| No cost access | Do not fetch or render cost data. |
| No export access | Hide export actions. |
| No builder mutation access | Read-only report configuration. |
| No schedule access | Hide schedule management. |
| Revoked access | Deny subsequent requests and downloads. |

Frontend visibility bukan security boundary. Backend tetap wajib memvalidasi setiap request.

---

# 18. Shared UI Components

Gunakan kembali existing components terlebih dahulu.

```text
components/
└── reports/
    ├── overview/
    │   ├── ReportsOverview
    │   ├── ExecutiveKpiGrid
    │   └── OperationalAttentionTable
    ├── filters/
    │   ├── GlobalReportFilters
    │   ├── DateRangeFilter
    │   └── ActiveFilterChips
    ├── work-orders/
    │   ├── WorkOrderTrendChart
    │   └── BacklogAnalysisTable
    ├── maintenance/
    │   ├── PMComplianceChart
    │   └── MaintenanceBreakdownChart
    ├── reliability/
    │   ├── ReliabilityKpiGrid
    │   └── AssetDowntimeChart
    ├── inventory/
    │   └── InventoryAnalyticsView
    ├── costs/
    │   ├── CostBreakdownChart
    │   └── CostDetailTable
    ├── technicians/
    │   └── TechnicianWorkloadTable
    ├── builder/
    │   ├── ReportConfigurationPanel
    │   └── ReportPreview
    ├── exports/
    │   ├── ReportExportDialog
    │   └── ExportHistoryTable
    ├── schedules/
    │   ├── ScheduledReportForm
    │   └── ScheduledReportTable
    └── shared/
        ├── ReportPageHeader
        ├── MetricCard
        ├── MetricDefinitionTooltip
        ├── ChartCard
        ├── ReportDataTable
        ├── DataAvailabilityIndicator
        ├── ReportSkeleton
        └── ReportEmptyState
```

Folder dan component names merupakan rekomendasi. Ikuti konvensi repository.

## 18.1 Shared Component Contracts

MetricCard: label, value, unit, availability state, period, comparison, definition, optional drill-down.

ChartCard: title, description, period, series, units, legend, data state, optional table view.

ReportDataTable: server-side pagination, sorting, filtering, column visibility, numeric alignment, authorized row navigation.

DataAvailabilityIndicator: distinguish valid, partial, missing, undefined, unsupported, and error states.

---

# 19. Interaction Design

## 19.1 Drill-down Analysis

```text
Overview KPI
    ↓
Filtered Report
    ↓
Chart Segment / Summary Row
    ↓
Filtered Source Records
    ↓
Existing Entity Detail
```

- Pertahankan date range dan compatible filters.
- Tampilkan breadcrumb dan drill-down context.
- Sediakan Clear Drill-down.
- Gunakan filter semantics yang sama dengan KPI calculation.
- Jika KPI denominator berbeda dari detail subset, jelaskan konteksnya.
- Validasi authorization ulang pada setiap level.

## 19.2 Loading and Refresh

- Skeleton mempertahankan ukuran card dan chart.
- Lazy-load chart components yang berat.
- Gunakan section-level loading agar seluruh halaman tidak selalu terblokir.
- Jika data lama dipertahankan selama refresh, labeli sebagai updating.
- Jangan menampilkan data lama sebagai hasil filter baru.
- Tampilkan last updated atau data as of jika dapat diketahui.

## 19.3 Empty, Error, and Access Denied

| State | Behavior |
|---|---|
| No matching records | Explain filters and offer reset. |
| No source data | Explain missing data requirements. |
| Unsupported feature | Do not activate fake functionality. |
| Partial data | Display coverage and limitations. |
| Query error | Safe error message and retry. |
| Access denied | No protected data exposure. |

## 19.4 Form and Mutation Feedback

Validasi client dan server, disable submit saat processing, cegah duplicate submission, pertahankan input saat validation error, dan tampilkan success hanya setelah backend mengonfirmasi.

Confirmation dialog diperlukan untuk delete report definition, delete schedule, dan tindakan lain yang berdampak sesuai kebijakan existing.

---

# 20. Responsive Design

## 20.1 Desktop

- Existing full sidebar.
- 12-column content grid.
- Four KPI cards per row jika ruang mencukupi.
- Two-column chart sections.
- Horizontal filter toolbar.
- Full-width detail tables.

## 20.2 Tablet

- Existing collapsed sidebar behavior.
- Two KPI cards per row.
- Chart sections dapat berubah menjadi single column.
- Advanced filter drawer.
- Horizontal table scrolling.

## 20.3 Mobile

- Existing mobile navigation.
- One or two KPI cards per row sesuai keterbacaan.
- Single-column charts.
- Compact filter summary dan filter drawer.
- Accessible chart legends.
- Prioritize essential table columns.
- Report Builder menggunakan stacked configuration and preview sections.

Jangan memaksakan desktop dashboard yang diperkecil pada mobile.

---

# 21. Accessibility

Target: WCAG 2.1 AA sebagai pedoman.

- Semantic HTML dan heading hierarchy.
- Keyboard navigation.
- Visible focus indicators.
- Accessible filter labels.
- Sufficient text and non-text contrast.
- Status tidak hanya dibedakan melalui warna.
- Chart memiliki accessible summary dan alternatif tabel.
- Tooltip penting dapat diakses melalui keyboard dan touch.
- Dialog memiliki focus management.
- Loading dan export status diumumkan secara aksesibel.
- Respect reduced-motion preferences.
- Numeric formatting konsisten dengan locale existing.

---

# 22. Technical Implementation Guidelines

## 22.1 Existing Stack

- Next.js 16 App Router.
- React 19.
- TypeScript.
- Tailwind CSS 4.
- Prisma ORM 7.
- PostgreSQL.

Jangan mengganti stack atau menambahkan dependency tanpa kebutuhan dan persetujuan yang jelas.

## 22.2 Analytical Architecture

```text
Report Page / Client Filters
            ↓
Server-side Report Entry Point
            ↓
Authentication & Authorization
            ↓
Scope Resolver + Filter Validation
            ↓
Report Service / KPI Registry
            ↓
Scoped Repository / Aggregation Queries
            ↓
PostgreSQL
            ↓
Typed Report Result
            ↓
KPI / Charts / Tables / Export
```

Diagram merupakan proposed logical architecture, bukan struktur folder wajib.

## 22.3 Next.js Implementation

- Server Components untuk initial data-driven rendering jika sesuai.
- Client Components untuk filters, interactive charts, builder, dan dialogs.
- Prisma hanya pada server-side layer.
- Lazy-load chart components sesuai kebutuhan.
- Gunakan existing server actions atau route handlers pattern.
- Jangan mengirim seluruh raw dataset ke browser untuk aggregation.
- Gunakan typed response contracts.

## 22.4 Query and Performance

- Database-level authorization filtering.
- Server-side aggregation, pagination, sorting.
- Avoid N+1 queries.
- Select only required fields.
- Use appropriate indexes berdasarkan query plan.
- Batasi date range, preview size, dan expensive query complexity sesuai kebijakan.
- Gunakan cache hanya jika scope isolation dan freshness dapat dijamin.
- Gunakan streaming atau background jobs untuk large exports.
- Jangan menambah materialized views, queue infrastructure, atau migration destruktif tanpa evaluasi dan persetujuan.

## 22.5 Consistency

Gunakan satu sumber formula untuk dashboard, reports, builder, dan export.

Report preview dan export harus memiliki filter, scope, formula version, dan data timestamp yang jelas. Jika data berubah setelah preview, jangan mengklaim hasil identik tanpa snapshot yang mendukungnya.

## 22.6 Data Presentation Restrictions

Dilarang membuat:

- Dummy production KPI.
- Fabricated failure events.
- Fake operating hours atau downtime.
- Invented maintenance cost.
- Simulated technician productivity.
- Fake inventory valuation.
- Fake export history.
- Simulated scheduled report execution.
- Arbitrary target values atau benchmark.

Gunakan empty state, N/A, atau data limitation yang sesuai.

---

# 23. Security & Audit Considerations

1. Authenticate and authorize every report endpoint.
2. Apply scope before querying and aggregating.
3. Validate filter IDs, dates, grouping, metrics, dan report definitions.
4. Prevent IDOR pada saved reports, schedules, dan export files.
5. Prevent arbitrary query execution pada Report Builder.
6. Protect sensitive cost and technician information.
7. Prevent cross-scope cache leakage.
8. Sanitize spreadsheet exports terhadap formula injection.
9. Protect temporary files dan enforce expiration.
10. Revalidate access untuk background jobs dan downloads.
11. Prevent duplicate export dan schedule execution.
12. Audit report definition changes, export requests/results, dan schedule changes sesuai existing audit policy.
13. Jangan menyimpan raw sensitive report content dalam application logs.
14. Jangan mengandalkan frontend sebagai authorization boundary.

Audit metadata dapat mencakup actor, action, entity reference, timestamp, filter configuration, effective scope reference, outcome, dan correlation ID sesuai existing policy.

---

# 24. UI & Functional Acceptance Criteria

## 24.1 General

- [ ] Existing application shell dan design tokens digunakan.
- [ ] Seluruh navigation dan actions mengikuti permission.
- [ ] Responsive desktop, tablet, mobile tersedia.
- [ ] Loading, empty, partial, error, dan access denied states tersedia.
- [ ] Tidak ada dummy production data atau non-functional actions.

## 24.2 Reports Overview

- [ ] KPI menggunakan centralized calculation.
- [ ] Global filters memengaruhi report secara konsisten.
- [ ] Chart memiliki unit, period, legend, dan accessible alternative.
- [ ] Operational attention berasal dari valid source records.
- [ ] Drill-down dapat ditelusuri ke existing entity details.

## 24.3 KPI Integrity

- [ ] Seluruh sepuluh KPI memiliki documented formula dan data requirements.
- [ ] KPI unsupported dilaporkan dan tidak disimulasikan.
- [ ] Division by zero ditangani.
- [ ] Missing data dibedakan dari zero.
- [ ] Cohort, timezone, period boundaries, dan aggregation diuji.
- [ ] Duplicate records dan double counting dicegah.
- [ ] KPI overview, detail, dan export konsisten.

## 24.4 Domain Reports

- [ ] Work Order Reports menggunakan authoritative WO records.
- [ ] Maintenance Reports menghubungkan schedule dengan execution history.
- [ ] Reliability Reports tidak mengarang failure, uptime, atau repair data.
- [ ] Inventory Reports menggunakan existing stock semantics.
- [ ] Cost Analysis tidak melakukan double counting.
- [ ] Technician Performance memiliki documented attribution rules.

## 24.5 Report Builder

- [ ] Dataset, dimension, dan metric menggunakan allowlist.
- [ ] Invalid configurations ditolak server.
- [ ] Preview menggunakan authorized real data.
- [ ] Saved report tidak memberikan akses tambahan.
- [ ] Save, edit, duplicate, dan delete hanya aktif jika didukung.

## 24.6 Export & Scheduled Reports

- [ ] CSV, XLSX, PDF, dan print diuji jika diimplementasikan.
- [ ] Export mencantumkan metadata, filter, dan scope.
- [ ] Export tidak terbatas pada current page tanpa label eksplisit.
- [ ] Unauthorized download ditolak.
- [ ] Expired files tidak dapat diakses.
- [ ] Schedule execution mengikuti timezone dan authorization.
- [ ] Duplicate execution dicegah.
- [ ] Failed generation dan delivery dibedakan.

## 24.7 Security and Regression

- [ ] Direct URL access tanpa permission ditolak.
- [ ] Cross-building dan cross-scope access ditolak.
- [ ] Filter options tidak membocorkan unauthorized entities.
- [ ] Aggregation tidak mencakup unauthorized records.
- [ ] Cache isolation diuji.
- [ ] Permission revocation pada saved reports dan exports diuji.
- [ ] Existing Work Order, Maintenance, Asset, dan Inventory tidak mengalami regression.
- [ ] Lint, TypeScript checks, dan relevant tests berhasil.

---

# 25. Recommended Implementation Sequence

| Phase | Task | Priority |
|---|---|---|
| 1 | Repository, schema, capability, and permission audit | Critical |
| 2 | KPI registry, formula definitions, and data contracts | Critical |
| 3 | Scoped report services and global filters | Critical |
| 4 | Shared report components and navigation | High |
| 5 | Reports Overview | High |
| 6 | Work Order Reports | High |
| 7 | Maintenance Reports | High |
| 8 | Asset Reliability Reports | High |
| 9 | Inventory Reports | High |
| 10 | Cost Analysis | High, data-dependent |
| 11 | Technician Performance | High, data-dependent |
| 12 | Report Builder | Medium |
| 13 | Export generation and print layouts | High |
| 14 | Export History | Medium |
| 15 | Scheduled Reports | Medium, infrastructure-dependent |
| 16 | Responsive, accessibility, and performance refinement | High |
| 17 | Security, calculation, regression, and acceptance testing | Critical |

Lakukan vertical slice dari authorized query hingga UI dan drill-down sebelum memperluas report lainnya.

---

# 26. Instructions for AI Coding Agent

## 26.1 Before Coding

1. Inspect repository, schema, migrations, existing routes, dan services.
2. Identify authoritative data source untuk setiap report.
3. Inspect Authentication, Authorization, RBAC, dan scope resolver.
4. Inspect design system dan reusable components.
5. Inspect existing chart, export, scheduler, dan storage capabilities.
6. Buat capability matrix: Supported, Partial, Missing, atau Blocked.
7. Buat KPI feasibility matrix berdasarkan required fields dan actual schema.
8. Dokumentasikan proposed routes, permission mapping, dan component reuse.
9. Identifikasi perubahan backend yang memerlukan approval.
10. Jangan mengasumsikan target state sudah tersedia.

## 26.2 During Implementation

- Preserve existing architecture.
- Reuse existing components and authorization mechanisms.
- Implement centralized KPI calculation.
- Apply database-level scope constraints.
- Implement responsive dashboard layouts.
- Implement interactive charts, accessible legends, dan tooltips.
- Implement global and report-specific filters.
- Implement server-side pagination dan drill-down.
- Implement lazy-loaded charts.
- Implement report preview dan export interfaces.
- Avoid unnecessary dependencies and destructive migrations.
- Do not fabricate data or success states.
- Do not modify unrelated modules.
- Do not bypass server-side authorization.

## 26.3 Before Completing

1. Verify all routes, actions, filters, and drill-down flows.
2. Verify KPI formulas against controlled test fixtures.
3. Verify zero denominator, missing data, partial data, dan timezone boundaries.
4. Verify cohort consistency and aggregation deduplication.
5. Verify role and scope behavior across reports and exports.
6. Verify responsive and accessible interaction.
7. Verify large dataset behavior.
8. Verify export and scheduling lifecycle jika diimplementasikan.
9. Run lint, TypeScript checks, dan relevant tests.
10. Report incomplete capabilities explicitly.

## 26.4 Required Agent Deliverables

- Repository and capability audit summary.
- Implemented route and component inventory.
- KPI formula and data-source matrix.
- Permission and scope mapping.
- Report filter contracts.
- Implemented dashboard and report pages.
- Export and schedule capability status.
- Test results and regression findings.
- Known limitations, blockers, and deferred tasks.
- List of changed files and approved architectural decisions.

---

# 27. Final Design Direction

Report & Analytics Management harus terlihat sebagai bagian integral dari Engineer.PU, bukan aplikasi BI terpisah.

Prioritas desain:

1. Executive clarity — informasi penting dapat dipahami dengan cepat.
2. Analytical depth — pengguna dapat bergerak dari summary menuju source records.
3. Data reliability — formula, periode, dan sumber data dapat diverifikasi.
4. Operational relevance — insight mendukung maintenance dan facility operations.
5. Permission-aware experience — setiap data dan action mengikuti authorized scope.
6. Professional consistency — seluruh halaman mengikuti visual language Engineer.PU.
7. Performance and scalability — laporan tetap usable pada dataset besar.

Definition of Done: halaman bukan sekadar terlihat lengkap, melainkan menampilkan data aktual yang terotorisasi, menggunakan KPI yang konsisten, menyediakan interaksi yang berfungsi, serta memiliki data lineage dan batasan yang jelas.

Dokumen ini merupakan UI/UX blueprint dan implementation guidance. Repository, database schema, permission catalog, KPI source fields, chart library, export infrastructure, dan scheduling infrastructure belum diperiksa dalam penyusunan dokumen ini. Layout, ukuran, nama komponen, proposed permission namespace, dan implementation sequence adalah rekomendasi desain yang harus diverifikasi sebelum coding. Fitur yang belum didukung harus dicatat sebagai dependency atau blocker, bukan dianggap selesai.
#