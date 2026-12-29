import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { getInventoryStats, listLowStock, listMovements } from "@/lib/inventory/service";
import InventoryTabs from "./inventory-tabs";
import {
  formatQty,
  formatWibDateTime,
  movementTypeClass,
  stockStatusClass,
} from "./formatters";

export const dynamic = "force-dynamic";

export default async function InventoryOverviewPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka modul Inventory."
      />
    );
  }

  const baseBalance = { sort: "qty" as const, order: "asc" as const, page: 1, pageSize: 6 };
  const [statsResult, lowStockResult, movementsResult] = await Promise.all([
    getInventoryStats(auth),
    listLowStock(auth, baseBalance),
    listMovements(auth, {
      sort: "occurredAt",
      order: "desc",
      page: 1,
      pageSize: 8,
    }),
  ]);

  const stats = statsResult.ok ? statsResult.data : null;
  const lowStock = lowStockResult.ok ? lowStockResult.data.rows : [];
  const movements = movementsResult.ok ? movementsResult.data.rows : [];
  const totalBalance = stats ? stats.inStock + stats.lowStock + stats.outOfStock : 0;
  const healthPct = (value: number) =>
    totalBalance === 0 ? 0 : Math.round((value / totalBalance) * 100);

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Overview</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Inventory Overview</h1>
          <p>Pantau kondisi persediaan, item menipis, dan aktivitas stok terbaru dalam scope Anda.</p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          <Link href="/inventory/parts" className="secondary-button">
            Katalog Part
          </Link>
          <Link href="/inventory/movements" className="secondary-button">
            Mutasi Stok
          </Link>
          {hasPermission(auth, "inv:opname") && (
            <Link href="/inventory/opname" className="primary-button">
              Stock Opname
            </Link>
          )}
        </div>
      </div>

      <InventoryTabs />

      {!stats ? (
        <div className="alert alert-error" role="alert">
          Gagal memuat ringkasan inventory.
        </div>
      ) : (
        <>
          <section className="kpi-grid pm-kpi-grid" aria-label="KPI Inventory">
            <Link href="/inventory/parts" className="kpi-card kpi-link">
              <span>Total Item Aktif</span>
              <strong>{formatQty(stats.totalItems)}</strong>
              <small>Master part aktif</small>
            </Link>
            <Link href="/inventory/balances?status=IN_STOCK" className="kpi-card kpi-link">
              <span>In Stock</span>
              <strong>{formatQty(stats.inStock)}</strong>
              <small>Saldo stok sehat</small>
            </Link>
            <Link href="/inventory/low-stock" className="kpi-card kpi-link">
              <span>Low Stock</span>
              <strong>{formatQty(stats.lowStock)}</strong>
              <small>Di bawah min stock</small>
            </Link>
            <Link href="/inventory/balances?status=OUT_OF_STOCK" className="kpi-card kpi-link">
              <span>Out of Stock</span>
              <strong>{formatQty(stats.outOfStock)}</strong>
              <small>Stok habis</small>
            </Link>
            {hasPermission(auth, "inv:pr-read") ? (
              <Link href="/inventory/purchase-requests" className="kpi-card kpi-link">
                <span>Pending Purchase Request</span>
                <strong>{formatQty(stats.pendingRequests)}</strong>
                <small>Belum selesai</small>
              </Link>
            ) : (
              <div className="kpi-card">
                <span>Pending Purchase Request</span>
                <strong>{formatQty(stats.pendingRequests)}</strong>
                <small>Belum selesai</small>
              </div>
            )}
            <Link href="/inventory/movements" className="kpi-card kpi-link">
              <span>Pending Adjustment</span>
              <strong>{formatQty(stats.pendingAdjustments)}</strong>
              <small>Menunggu persetujuan</small>
            </Link>
          </section>

          <section className="inv-overview-grid">
            <div className="asset-panel">
              <div className="pm-panel-head">
                <div>
                  <h3>Stock Health</h3>
                  <p>Komposisi status saldo stok per gedung dalam scope.</p>
                </div>
              </div>
              <div className="inv-health-list">
                <div className="inv-health-row">
                  <span>In Stock</span>
                  <div className="inv-health-bar" aria-hidden="true">
                    <span className="inv-health-fill inv-health-success" style={{ width: `${healthPct(stats.inStock)}%` }} />
                  </div>
                  <strong>{stats.inStock} ({healthPct(stats.inStock)}%)</strong>
                </div>
                <div className="inv-health-row">
                  <span>Low Stock</span>
                  <div className="inv-health-bar" aria-hidden="true">
                    <span className="inv-health-fill inv-health-warning" style={{ width: `${healthPct(stats.lowStock)}%` }} />
                  </div>
                  <strong>{stats.lowStock} ({healthPct(stats.lowStock)}%)</strong>
                </div>
                <div className="inv-health-row">
                  <span>Out of Stock</span>
                  <div className="inv-health-bar" aria-hidden="true">
                    <span className="inv-health-fill inv-health-danger" style={{ width: `${healthPct(stats.outOfStock)}%` }} />
                  </div>
                  <strong>{stats.outOfStock} ({healthPct(stats.outOfStock)}%)</strong>
                </div>
              </div>
              <div className="pm-subsection">
                <h4>Perhatian</h4>
                <div className="pm-alert-list">
                  <Link href="/inventory/low-stock" className="pm-alert-row pm-alert-danger">
                    <strong>{stats.lowStock + stats.outOfStock}</strong>
                    <span>Item perlu replenishment (low/out of stock)</span>
                  </Link>
                  <Link href="/inventory/movements" className="pm-alert-row pm-alert-amber">
                    <strong>{stats.pendingAdjustments}</strong>
                    <span>Penyesuaian menunggu persetujuan Chief</span>
                  </Link>
                  {hasPermission(auth, "inv:pr-read") ? (
                    <Link href="/inventory/purchase-requests" className="pm-alert-row pm-alert-info">
                      <strong>{stats.pendingRequests}</strong>
                      <span>Purchase request belum selesai</span>
                    </Link>
                  ) : (
                    <div className="pm-alert-row pm-alert-info">
                      <strong>{stats.pendingRequests}</strong>
                      <span>Purchase request belum selesai</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="asset-panel">
              <div className="pm-panel-head">
                <div>
                  <h3>Low Stock</h3>
                  <p>Saldo di bawah minimum per gedung.</p>
                </div>
                <Link href="/inventory/low-stock" className="secondary-button">
                  Lihat Semua
                </Link>
              </div>
              {lowStock.length === 0 ? (
                <div className="wr-empty">
                  <strong>Tidak ada low stock</strong>
                  <p>Semua saldo berada pada atau di atas min stock.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table inv-table">
                    <thead>
                      <tr>
                        <th>Part</th>
                        <th>Gedung</th>
                        <th>Qty / Min</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lowStock.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <Link href={`/inventory/parts/${row.partId}`}>
                              <strong>{row.part.code}</strong>
                            </Link>
                            <small>{row.part.name}</small>
                          </td>
                          <td>{row.building.name}</td>
                          <td>
                            {formatQty(row.qty)} / {formatQty(row.part.minStock)} {row.part.unit}
                          </td>
                          <td>
                            <span className={stockStatusClass(row.status)}>
                              {row.status === "OUT_OF_STOCK" ? "Out of Stock" : "Low Stock"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="asset-panel inv-recent-panel" aria-labelledby="inv-recent-heading">
            <div className="pm-panel-head">
              <div>
                <h3 id="inv-recent-heading">Recent Movements</h3>
                <p>Mutasi stok terbaru dalam scope Anda.</p>
              </div>
              <Link href="/inventory/movements" className="secondary-button">
                Semua Mutasi
              </Link>
            </div>
            {movements.length === 0 ? (
              <div className="wr-empty">
                <strong>Belum ada mutasi stok</strong>
                <p>Transaksi penerimaan, pemakaian WO, dan penyesuaian akan tampil di sini.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr>
                      <th>Waktu (WIB)</th>
                      <th>Tipe</th>
                      <th>Part</th>
                      <th>Gedung</th>
                      <th>Qty</th>
                      <th>Referensi</th>
                      <th>Oleh</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((movement) => (
                      <tr key={movement.id}>
                        <td>{formatWibDateTime(movement.occurredAt)}</td>
                        <td>
                          <span className={movementTypeClass(movement.type)}>
                            {movement.type === "IN" ? "IN" : movement.type === "OUT" ? "OUT" : "ADJUST"}
                          </span>
                        </td>
                        <td>
                          <Link href={`/inventory/parts/${movement.partId}`}>
                            <strong>{movement.part.code}</strong>
                          </Link>
                          <small>{movement.part.name}</small>
                        </td>
                        <td>{movement.building.name}</td>
                        <td className={movement.qty < 0 ? "inv-qty-out" : "inv-qty-in"}>
                          {movement.qty > 0 ? "+" : ""}
                          {formatQty(movement.qty)} {movement.part.unit}
                        </td>
                        <td>
                          {movement.refType ?? movement.type}
                          {movement.refId ? ` #${movement.refId}` : ""}
                          {movement.referenceNumber ? ` · ${movement.referenceNumber}` : ""}
                        </td>
                        <td>{movement.createdBy.name}</td>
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
