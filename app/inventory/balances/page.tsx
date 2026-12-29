import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { STOCK_STATUS_LABELS, STOCK_STATUSES } from "@/lib/inventory/rules";
import { parseBalanceListQuery } from "@/lib/inventory/schemas";
import { listBalances } from "@/lib/inventory/service";
import { getInventoryBuildings } from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { pageHref, searchParamsToUrlSearchParams } from "../query";
import {
  formatQty,
  formatWibDateTime,
  stockStatusClass,
} from "../formatters";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryBalancesPage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat saldo stok."
      />
    );
  }
  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parseBalanceListQuery(params);
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = parsed.filters;
  const [result, buildings] = await Promise.all([
    listBalances(auth, filters),
    getInventoryBuildings(auth),
  ]);
  const rows = result.ok ? result.data.rows : [];
  const total = result.ok ? result.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const path = "/inventory/balances";

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Stock Balances</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Stock Balances</h1>
          <p>Saldo stok aktual per part dan gedung dalam scope Anda.</p>
        </div>
      </div>

      <InventoryTabs />

      <form className="wr-filter-bar" action={path} method="get">
        <div className="form-field">
          <label htmlFor="inv-bal-q">Cari Part</label>
          <input id="inv-bal-q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Kode atau nama part" />
        </div>
        <div className="form-field">
          <label htmlFor="inv-bal-building">Gedung</label>
          <select id="inv-bal-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-bal-status">Status</label>
          <select id="inv-bal-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua</option>
            {STOCK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STOCK_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-bal-sort">Urutkan</label>
          <select id="inv-bal-sort" name="sort" defaultValue={filters.sort}>
            <option value="partCode">Kode Part</option>
            <option value="qty">Qty</option>
            <option value="updatedAt">Terakhir Diubah</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-bal-order">Arah</label>
          <select id="inv-bal-order" name="order" defaultValue={filters.order}>
            <option value="asc">Naik</option>
            <option value="desc">Turun</option>
          </select>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">Terapkan</button>
          <Link href={path} className="secondary-button">Reset</Link>
        </div>
      </form>

      <section className="asset-panel wr-panel" aria-labelledby="inv-balances-heading">
        <div className="asset-toolbar">
          <h2 id="inv-balances-heading">Saldo Stok ({total})</h2>
        </div>
        {!result.ok ? (
          <div className="alert alert-error" role="alert">{result.message ?? "Gagal memuat saldo stok."}</div>
        ) : rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Tidak ada saldo stok</strong>
            <p>Belum ada saldo yang cocok dengan filter dalam scope Anda.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap wr-table-wrap" role="region" aria-label="Daftar saldo stok" tabIndex={0}>
              <table className="data-table inv-table">
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>Gedung</th>
                    <th>On Hand</th>
                    <th>Reserved</th>
                    <th>Available</th>
                    <th>Min Stock</th>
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
                      <td>{formatQty(row.reservedQty)}</td>
                      <td>{formatQty(row.availableQty)}</td>
                      <td>{formatQty(row.part.minStock)}</td>
                      <td>
                        <span className={stockStatusClass(row.status)}>
                          {STOCK_STATUS_LABELS[row.status]}
                        </span>
                      </td>
                      <td>{formatWibDateTime(row.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pagination" aria-label="Paginasi saldo stok">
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
