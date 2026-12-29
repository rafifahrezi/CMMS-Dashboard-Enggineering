import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  STOCK_ADJUSTMENT_STATUS_LABELS,
  STOCK_MOVEMENT_STATUS_LABELS,
  STOCK_MOVEMENT_STATUSES,
  STOCK_MOVEMENT_TYPE_LABELS,
  STOCK_MOVEMENT_TYPES,
} from "@/lib/inventory/rules";
import {
  parseAdjustmentListQuery,
  parseMovementListQuery,
} from "@/lib/inventory/schemas";
import {
  listAdjustments,
  listMovements,
} from "@/lib/inventory/service";
import {
  getInventoryBuildings,
  getInventoryParts,
} from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { pageHref, searchParamsToUrlSearchParams } from "../query";
import {
  formatQty,
  formatWibDateTime,
  movementTypeClass,
  statusClass,
} from "../formatters";
import {
  AdjustmentForm,
  DecisionButtons,
  StockInForm,
} from "../inventory-client";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryMovementsPage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat mutasi stok."
      />
    );
  }
  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parseMovementListQuery(params);
  const adjParsed = parseAdjustmentListQuery(new URLSearchParams());
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = parsed.filters;
  const adjustmentFilters = adjParsed.ok
    ? { ...adjParsed.filters, pageSize: 10 }
    : { page: 1, pageSize: 10 };
  const canStockIn = hasPermission(auth, "inv:stock-in");
  const canAdjust = hasPermission(auth, "inv:adjust");
  const canApprove = hasPermission(auth, "inv:adjust-approve") && auth.role === "CHIEF";
  const needsForms = canStockIn || canAdjust;

  const [result, adjustmentsResult, buildings, parts] = await Promise.all([
    listMovements(auth, filters),
    listAdjustments(auth, adjustmentFilters),
    getInventoryBuildings(auth),
    needsForms ? getInventoryParts(true) : Promise.resolve([]),
  ]);
  const rows = result.ok ? result.data.rows : [];
  const total = result.ok ? result.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const adjustments = adjustmentsResult.ok ? adjustmentsResult.data.rows : [];
  const path = "/inventory/movements";

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Stock Movements</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Stock Movements</h1>
          <p>
            Riwayat penerimaan, pemakaian via Work Order, dan penyesuaian stok. Semua mutasi
            tercatat dalam satu transaksi dengan saldo.
          </p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          <Link href="/inventory/balances" className="secondary-button">Saldo Stok</Link>
          <Link href="/inventory/low-stock" className="secondary-button">Low Stock</Link>
        </div>
      </div>

      <InventoryTabs />

      {canStockIn && <StockInForm parts={parts} buildings={buildings} />}
      {canAdjust && <AdjustmentForm parts={parts} buildings={buildings} />}

      <section className="asset-panel wr-panel inv-adjust-panel" aria-labelledby="inv-adj-heading">
        <div className="asset-toolbar">
          <h2 id="inv-adj-heading">Penyesuaian Stok (Adjustment)</h2>
          <span className="wo-muted">Penyesuaian wajib alasan dan persetujuan Chief.</span>
        </div>
        {adjustments.length === 0 ? (
          <div className="wr-empty">
            <strong>Belum ada penyesuaian</strong>
            <p>Permintaan penyesuaian stok akan tampil di sini.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table inv-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Part</th>
                  <th>Gedung</th>
                  <th>Sebelum → Sesudah</th>
                  <th>Alasan</th>
                  <th>Status</th>
                  <th>Pemohon</th>
                  <th>Waktu (WIB)</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {adjustments.map((adj) => (
                  <tr key={adj.id}>
                    <td><strong>{adj.referenceNumber}</strong></td>
                    <td>
                      <Link href={`/inventory/parts/${adj.partId}`}>{adj.part.code}</Link>
                      <small>{adj.part.name}</small>
                    </td>
                    <td>{adj.building.name}</td>
                    <td>
                      {formatQty(adj.previousQty)} → {formatQty(adj.newQty)}{" "}
                      <small>({adj.adjustmentQty > 0 ? "+" : ""}{formatQty(adj.adjustmentQty)})</small>
                    </td>
                    <td>{adj.reason}</td>
                    <td>
                      <span className={statusClass(adj.status)}>
                        {STOCK_ADJUSTMENT_STATUS_LABELS[adj.status]}
                      </span>
                    </td>
                    <td>{adj.requestedBy.name}</td>
                    <td>{formatWibDateTime(adj.createdAt)}</td>
                    <td>
                      {adj.status === "PENDING" && canApprove ? (
                        <DecisionButtons url={`/api/inventory/adjustments/${adj.id}/approve`} />
                      ) : adj.status === "PENDING" ? (
                        <small>Menunggu Chief</small>
                      ) : adj.decisionNote ? (
                        <small>{adj.decisionNote}</small>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <form className="wr-filter-bar" action={path} method="get">
        <div className="form-field">
          <label htmlFor="inv-mv-q">Cari</label>
          <input id="inv-mv-q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Ref, part, petugas" />
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-type">Tipe</label>
          <select id="inv-mv-type" name="type" defaultValue={filters.type ?? ""}>
            <option value="">Semua</option>
            {STOCK_MOVEMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {STOCK_MOVEMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-status">Status</label>
          <select id="inv-mv-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua</option>
            {STOCK_MOVEMENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STOCK_MOVEMENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-building">Gedung</label>
          <select id="inv-mv-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-from">Dari (WIB)</label>
          <input id="inv-mv-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-to">Sampai (WIB)</label>
          <input id="inv-mv-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-sort">Urutkan</label>
          <select id="inv-mv-sort" name="sort" defaultValue={filters.sort}>
            <option value="occurredAt">Waktu Mutasi</option>
            <option value="createdAt">Waktu Input</option>
            <option value="qty">Qty</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-mv-order">Arah</label>
          <select id="inv-mv-order" name="order" defaultValue={filters.order}>
            <option value="asc">Naik</option>
            <option value="desc">Turun</option>
          </select>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">Terapkan</button>
          <Link href={path} className="secondary-button">Reset</Link>
        </div>
      </form>

      <section className="asset-panel wr-panel" aria-labelledby="inv-mv-heading">
        <div className="asset-toolbar">
          <h2 id="inv-mv-heading">Riwayat Mutasi ({total})</h2>
        </div>
        {!result.ok ? (
          <div className="alert alert-error" role="alert">{result.message ?? "Gagal memuat mutasi."}</div>
        ) : rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Tidak ada mutasi stok</strong>
            <p>Belum ada transaksi yang cocok dengan filter dalam scope Anda.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap wr-table-wrap" role="region" aria-label="Daftar mutasi stok" tabIndex={0}>
              <table className="data-table inv-table">
                <thead>
                  <tr>
                    <th>Waktu (WIB)</th>
                    <th>Tipe</th>
                    <th>Referensi</th>
                    <th>Part</th>
                    <th>Gedung</th>
                    <th>Qty</th>
                    <th>Keterangan</th>
                    <th>Oleh</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((movement) => (
                    <tr key={movement.id}>
                      <td>{formatWibDateTime(movement.occurredAt)}</td>
                      <td>
                        <span className={movementTypeClass(movement.type)}>{movement.type}</span>
                        {movement.status !== "POSTED" && <small>{movement.status}</small>}
                      </td>
                      <td>
                        <strong>{movement.referenceNumber}</strong>
                        <small>
                          {movement.refType ?? "—"}
                          {movement.refId ? ` #${movement.refId}` : ""}
                        </small>
                      </td>
                      <td>
                        <Link href={`/inventory/parts/${movement.partId}`}>{movement.part.code}</Link>
                        <small>{movement.part.name}</small>
                      </td>
                      <td>{movement.building.name}</td>
                      <td className={movement.qty < 0 ? "inv-qty-out" : "inv-qty-in"}>
                        {movement.qty > 0 ? "+" : ""}
                        {formatQty(movement.qty)} {movement.part.unit}
                      </td>
                      <td>
                        {movement.reason ?? "—"}
                        {movement.supplier ? <small>Supplier: {movement.supplier}</small> : null}
                        {movement.notes ? <small>{movement.notes}</small> : null}
                      </td>
                      <td>{movement.createdBy.name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pagination" aria-label="Paginasi mutasi stok">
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
