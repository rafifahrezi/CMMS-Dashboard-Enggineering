import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  STOCK_COUNT_STATUS_LABELS,
  STOCK_COUNT_STATUSES,
} from "@/lib/inventory/rules";
import { parseOpnameListQuery } from "@/lib/inventory/schemas";
import { listStockCounts } from "@/lib/inventory/service";
import {
  getInventoryBuildings,
  getInventoryParts,
} from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { pageHref, searchParamsToUrlSearchParams } from "../query";
import { formatQty, formatWibDateTime, statusClass } from "../formatters";
import { DecisionButtons, OpnameCreateForm } from "../inventory-client";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryOpnamePage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka stock opname."
      />
    );
  }
  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parseOpnameListQuery(params);
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = { ...parsed.filters, pageSize: 15 };
  const canCreate = hasPermission(auth, "inv:opname");
  const canApprove = hasPermission(auth, "inv:adjust-approve") && auth.role === "CHIEF";
  const [result, buildings, parts] = await Promise.all([
    listStockCounts(auth, filters),
    getInventoryBuildings(auth),
    canCreate ? getInventoryParts(true) : Promise.resolve([]),
  ]);
  const rows = result.ok ? result.data.rows : [];
  const total = result.ok ? result.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const path = "/inventory/opname";

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Stock Opname</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Stock Opname</h1>
          <p>
            Sesi perhitungan fisik per gedung. Qty sistem disimpan sebagai snapshot saat sesi
            dibuat; selisih diterapkan sebagai ADJUST setelah persetujuan Chief.
          </p>
        </div>
      </div>

      <InventoryTabs />

      {canCreate && <OpnameCreateForm parts={parts} buildings={buildings} />}

      <form className="wr-filter-bar" action={path} method="get">
        <div className="form-field">
          <label htmlFor="inv-op-status">Status</label>
          <select id="inv-op-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua</option>
            {STOCK_COUNT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STOCK_COUNT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-op-building">Gedung</label>
          <select id="inv-op-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">Terapkan</button>
          <Link href={path} className="secondary-button">Reset</Link>
        </div>
      </form>

      <section className="asset-panel wr-panel" aria-labelledby="inv-opname-heading">
        <div className="asset-toolbar">
          <h2 id="inv-opname-heading">Sesi Opname ({total})</h2>
          <span className="wo-muted">Persetujuan akhir oleh Chief Engineering, bukan pemohon.</span>
        </div>
        {!result.ok ? (
          <div className="alert alert-error" role="alert">{result.message ?? "Gagal memuat stock opname."}</div>
        ) : rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Belum ada sesi opname</strong>
            <p>
              {canCreate
                ? "Buat sesi baru menggunakan form di atas."
                : "Sesi stock opname akan tampil di sini setelah dibuat Supervisor."}
            </p>
          </div>
        ) : (
          <div className="inv-opname-list">
            {rows.map((count) => (
              <article key={count.id} className="inv-opname-card">
                <header className="inv-opname-card-head">
                  <div>
                    <h3>{count.countNumber}</h3>
                    <p>
                      {count.building.name} · Diajukan {count.requestedBy.name} ·{" "}
                      {formatWibDateTime(count.createdAt)}
                    </p>
                  </div>
                  <span className={statusClass(count.status)}>
                    {STOCK_COUNT_STATUS_LABELS[count.status]}
                  </span>
                </header>
                {count.notes && <p className="wo-muted">Catatan: {count.notes}</p>}
                <div className="table-wrap">
                  <table className="data-table inv-table">
                    <thead>
                      <tr>
                        <th>Part</th>
                        <th>Snapshot Sistem</th>
                        <th>Qty Terhitung</th>
                        <th>Selisih</th>
                        <th>Catatan Item</th>
                      </tr>
                    </thead>
                    <tbody>
                      {count.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <Link href={`/inventory/parts/${item.partId}`}>{item.part.code}</Link>
                            <small>{item.part.name}</small>
                          </td>
                          <td>{formatQty(item.systemQty)} {item.part.unit}</td>
                          <td>{formatQty(item.countedQty)} {item.part.unit}</td>
                          <td className={item.varianceQty < 0 ? "inv-qty-out" : item.varianceQty > 0 ? "inv-qty-in" : ""}>
                            {item.varianceQty > 0 ? "+" : ""}
                            {formatQty(item.varianceQty)}
                          </td>
                          <td>{item.notes ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {count.notes && count.status === "APPROVED" && count.decisionNote && (
                  <p className="wo-muted">Catatan keputusan: {count.decisionNote}</p>
                )}
                {count.status === "SUBMITTED" && canApprove && (
                  <div className="inv-opname-actions">
                    <DecisionButtons url={`/api/inventory/opname/${count.id}/approve`} />
                  </div>
                )}
                {count.status === "SUBMITTED" && !canApprove && (
                  <p className="wo-muted">Menunggu persetujuan Chief.</p>
                )}
              </article>
            ))}
            <nav className="pagination" aria-label="Paginasi stock opname">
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
          </div>
        )}
      </section>
    </main>
  );
}
