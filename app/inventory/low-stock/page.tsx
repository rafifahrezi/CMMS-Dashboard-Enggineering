import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { parseLowStockQuery } from "@/lib/inventory/schemas";
import { listLowStock } from "@/lib/inventory/service";
import { getInventoryBuildings } from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { pageHref, searchParamsToUrlSearchParams } from "../query";
import { formatQty, formatWibDateTime, stockStatusClass } from "../formatters";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryLowStockPage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat low stock."
      />
    );
  }
  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parseLowStockQuery(params);
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = parsed.filters;
  const [result, buildings] = await Promise.all([
    listLowStock(auth, filters),
    getInventoryBuildings(auth),
  ]);
  const rows = result.ok ? result.data.rows : [];
  const total = result.ok ? result.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const path = "/inventory/low-stock";

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Low Stock</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Low Stock Alerts</h1>
          <p>Saldo stok di bawah min stock per gedung dalam scope Anda.</p>
        </div>
      </div>

      <InventoryTabs />

      <form className="wr-filter-bar" action={path} method="get">
        <div className="form-field">
          <label htmlFor="inv-low-building">Gedung</label>
          <select id="inv-low-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-low-q">Cari</label>
          <input id="inv-low-q" name="q" type="search" defaultValue={filters.q ?? ""} />
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">Terapkan</button>
          <Link href={path} className="secondary-button">Reset</Link>
        </div>
      </form>

      <section className="asset-panel wr-panel" aria-labelledby="inv-low-heading">
        <div className="asset-toolbar">
          <h2 id="inv-low-heading">Item Menipis ({total})</h2>
        </div>
        {!result.ok ? (
          <div className="alert alert-error" role="alert">{result.message ?? "Gagal memuat low stock."}</div>
        ) : rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Tidak ada low stock</strong>
            <p>Semua saldo dalam scope berada pada atau di atas min stock.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table inv-table">
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>Gedung</th>
                    <th>Qty</th>
                    <th>Min</th>
                    <th>Kekurangan</th>
                    <th>Status</th>
                    <th>Diperbarui (WIB)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/inventory/parts/${row.partId}`} className="wr-number">
                          {row.part.code}
                        </Link>
                        <small>{row.part.name}</small>
                      </td>
                      <td>{row.building.name}</td>
                      <td>{formatQty(row.qty)} {row.part.unit}</td>
                      <td>{formatQty(row.part.minStock)}</td>
                      <td>{formatQty(Math.max(0, row.part.minStock - row.qty))}</td>
                      <td>
                        <span className={stockStatusClass(row.status)}>
                          {row.status === "OUT_OF_STOCK" ? "Out of Stock" : "Low Stock"}
                        </span>
                      </td>
                      <td>{formatWibDateTime(row.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pagination" aria-label="Paginasi low stock">
              {filters.page > 1 ? (
                <Link href={pageHref(path, params, filters.page - 1)}>‹ Sebelumnya</Link>
              ) : (
                <span className="pagination-disabled">‹ Sebelumnya</span>
              )}
              <span>Halaman {filters.page} dari {totalPages}</span>
              {filters.page < totalPages ? (
                <Link href={pageHref(path, params, filters.page + 1)}>Berikutnya ›</Link>
              ) : (
                <span className="pagination-disabled">Berikutnya ›</span>
              )}
            </nav>
          </>
        )}
      </section>
    </main>
  );
}
