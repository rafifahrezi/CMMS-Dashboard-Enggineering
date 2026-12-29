import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { parseInventoryReportQuery } from "@/lib/inventory/schemas";
import { getInventoryReport } from "@/lib/inventory/service";
import { getInventoryBuildings } from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { searchParamsToUrlSearchParams } from "../query";
import {
  formatQty,
  formatWibDateTime,
  movementTypeClass,
  stockStatusClass,
} from "../formatters";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryReportsPage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka laporan inventory."
      />
    );
  }
  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parseInventoryReportQuery(params);
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = parsed.filters;
  const [result, buildings] = await Promise.all([
    getInventoryReport(auth, filters),
    getInventoryBuildings(auth),
  ]);
  const report = result.ok ? result.data : null;
  const canExport = hasPermission(auth, "report.export");
  const exportParams = new URLSearchParams();
  if (filters.from) exportParams.set("from", filters.from);
  if (filters.to) exportParams.set("to", filters.to);
  if (filters.buildingId) exportParams.set("buildingId", String(filters.buildingId));
  if (filters.partId) exportParams.set("partId", String(filters.partId));
  if (filters.category) exportParams.set("category", filters.category);

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Reports</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Inventory Reports</h1>
          <p>Ringkasan stok, pergerakan, konsumsi part, dan kondisi per gedung dari data aktual.</p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          {canExport && report && (
            <a href={`/api/inventory/reports/export?${exportParams.toString()}`} className="secondary-button">
              Export CSV
            </a>
          )}
        </div>
      </div>

      <InventoryTabs />

      <form className="wr-filter-bar" action="/inventory/reports" method="get">
        <div className="form-field">
          <label htmlFor="inv-rep-from">Dari Tanggal (WIB)</label>
          <input id="inv-rep-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-rep-to">Sampai Tanggal (WIB)</label>
          <input id="inv-rep-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-rep-building">Gedung</label>
          <select id="inv-rep-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-rep-category">Kategori</label>
          <input id="inv-rep-category" name="category" maxLength={80} defaultValue={filters.category ?? ""} />
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">Terapkan</button>
          <Link href="/inventory/reports" className="secondary-button">Reset</Link>
        </div>
      </form>

      {!result.ok || !report ? (
        <div className="alert alert-error" role="alert">
          {!result.ok ? result.message ?? "Gagal memuat laporan inventory." : "Laporan tidak tersedia."}
        </div>
      ) : (
        <>
          <section className="kpi-grid pm-kpi-grid" aria-label="Ringkasan laporan inventory">
            <div className="kpi-card">
              <span>Saldo Stok</span>
              <strong>{formatQty(report.summary.totalItems)}</strong>
              <small>Baris part per gedung</small>
            </div>
            <div className="kpi-card">
              <span>Total On Hand</span>
              <strong>{formatQty(report.summary.totalOnHand)}</strong>
              <small>Akumulasi qty dalam filter</small>
            </div>
            <div className="kpi-card">
              <span>Low / Out of Stock</span>
              <strong>{formatQty(report.summary.lowStock)} / {formatQty(report.summary.outOfStock)}</strong>
              <small>Perlu perhatian</small>
            </div>
            <div className="kpi-card">
              <span>Mutasi Masuk / Keluar</span>
              <strong>{formatQty(report.summary.movementsIn.count)} / {formatQty(report.summary.movementsOut.count)}</strong>
              <small>Transaksi pada periode</small>
            </div>
            <div className="kpi-card">
              <span>Qty Masuk / Keluar</span>
              <strong>{formatQty(report.summary.movementsIn.qty)} / {formatQty(Math.abs(report.summary.movementsOut.qty))}</strong>
              <small>Akumulasi qty mutasi</small>
            </div>
            <div className="kpi-card">
              <span>Penyesuaian</span>
              <strong>{formatQty(report.summary.movementsAdjust.count)}</strong>
              <small>Net {report.summary.movementsAdjust.qty > 0 ? "+" : ""}{formatQty(report.summary.movementsAdjust.qty)}</small>
            </div>
          </section>

          <section className="asset-panel wo-panel">
            <h2>Warehouse Report</h2>
            {report.warehouseRows.length === 0 ? (
              <p className="wo-muted">Tidak ada saldo stok dalam filter ini.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr><th>Gedung</th><th>Jumlah Item</th><th>Total Qty</th><th>Low Stock</th><th>Out of Stock</th></tr>
                  </thead>
                  <tbody>
                    {report.warehouseRows.map((row) => (
                      <tr key={row.buildingId}>
                        <td>{row.code} — {row.name}</td>
                        <td>{formatQty(row.itemCount)}</td>
                        <td>{formatQty(row.totalQty)}</td>
                        <td>{formatQty(row.lowStock)}</td>
                        <td>{formatQty(row.outOfStock)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="asset-panel wo-panel">
            <h2>Consumption Report</h2>
            {report.consumption.length === 0 ? (
              <p className="wo-muted">Belum ada pemakaian (OUT) pada periode/filter ini.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr><th>Part</th><th>Total Qty Keluar</th><th>Transaksi</th></tr>
                  </thead>
                  <tbody>
                    {report.consumption.map((row) => (
                      <tr key={row.partId}>
                        <td>
                          <Link href={`/inventory/parts/${row.partId}`}>{row.code}</Link>
                          <small>{row.name}</small>
                        </td>
                        <td>{formatQty(row.qty)} {row.unit}</td>
                        <td>{formatQty(row.count)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="asset-panel wo-panel">
            <h2>Stock Movement Report</h2>
            {report.movements.length === 0 ? (
              <p className="wo-muted">Tidak ada mutasi pada periode/filter ini.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr><th>Waktu (WIB)</th><th>Tipe</th><th>Part</th><th>Gedung</th><th>Qty</th><th>Referensi</th><th>Oleh</th></tr>
                  </thead>
                  <tbody>
                    {report.movements.map((movement) => (
                      <tr key={movement.id}>
                        <td>{formatWibDateTime(movement.occurredAt)}</td>
                        <td><span className={movementTypeClass(movement.type)}>{movement.type}</span></td>
                        <td>{movement.part.code} — {movement.part.name}</td>
                        <td>{movement.building.name}</td>
                        <td className={movement.qty < 0 ? "inv-qty-out" : "inv-qty-in"}>
                          {movement.qty > 0 ? "+" : ""}{formatQty(movement.qty)}
                        </td>
                        <td>
                          {movement.referenceNumber}
                          {movement.refType ? ` · ${movement.refType}` : ""}
                          {movement.refId ? ` #${movement.refId}` : ""}
                        </td>
                        <td>{movement.createdBy.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="asset-panel wo-panel">
            <h2>Stock Report</h2>
            {report.stockRows.length === 0 ? (
              <p className="wo-muted">Tidak ada saldo stok pada filter ini.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr><th>Part</th><th>Gedung</th><th>On Hand</th><th>Reserved</th><th>Available</th><th>Min</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {report.stockRows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link href={`/inventory/parts/${row.partId}`}>{row.part.code}</Link>
                          <small>{row.part.name}</small>
                        </td>
                        <td>{row.building.name}</td>
                        <td>{formatQty(row.qty)} {row.part.unit}</td>
                        <td>{formatQty(row.reservedQty)}</td>
                        <td>{formatQty(row.availableQty)}</td>
                        <td>{formatQty(row.part.minStock)}</td>
                        <td><span className={stockStatusClass(row.status)}>{row.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
