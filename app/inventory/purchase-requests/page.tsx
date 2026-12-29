import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PURCHASE_REQUEST_STATUS_LABELS,
  PURCHASE_REQUEST_STATUSES,
} from "@/lib/inventory/rules";
import { parsePrListQuery } from "@/lib/inventory/schemas";
import { listPurchaseRequests } from "@/lib/inventory/service";
import {
  getInventoryBuildings,
  getInventoryParts,
} from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { pageHref, searchParamsToUrlSearchParams } from "../query";
import {
  formatRupiah,
  formatWibDate,
  formatWibDateTime,
  statusClass,
} from "../formatters";
import { DecisionButtons, PurchaseRequestCreateForm } from "../inventory-client";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryPurchaseRequestsPage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:pr-read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka purchase request."
      />
    );
  }
  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parsePrListQuery(params);
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = { ...parsed.filters, pageSize: 15 };
  const canCreate = hasPermission(auth, "inv:pr-create");
  const canApprove = hasPermission(auth, "inv:pr-approve");
  const [result, buildings, parts] = await Promise.all([
    listPurchaseRequests(auth, filters),
    getInventoryBuildings(auth),
    canCreate ? getInventoryParts(true) : Promise.resolve([]),
  ]);
  const rows = result.ok ? result.data.rows : [];
  const total = result.ok ? result.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const path = "/inventory/purchase-requests";
  const bmThresholdRaw = process.env.INV_PR_BM_ABOVE?.trim() ?? "";
  const bmThreshold = /^\d+$/.test(bmThresholdRaw) ? Number.parseInt(bmThresholdRaw, 10) : null;

  function canDecide(row: (typeof rows)[number]): boolean {
    if (!canApprove) return false;
    if (row.status !== "PENDING_APPROVAL" && row.status !== "SUBMITTED") return false;
    if (row.requestedById === auth.userId) return false;
    if (auth.role === "CHIEF") return true;
    if (auth.role === "BUILDING_MANAGER") {
      if (bmThreshold === null) return false;
      const totalCost = Number(row.totalEstimatedCost ?? 0);
      return totalCost >= bmThreshold;
    }
    return false;
  }

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Purchase Requests</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Purchase Requests</h1>
          <p>Permintaan pembelian part per gedung beserta alur persetujuan Building Manager / Chief.</p>
        </div>
      </div>

      <InventoryTabs />

      {canCreate && <PurchaseRequestCreateForm parts={parts} buildings={buildings} />}

      <form className="wr-filter-bar" action={path} method="get">
        <div className="form-field">
          <label htmlFor="inv-pr-q">Cari</label>
          <input id="inv-pr-q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Part atau pemohon" />
        </div>
        <div className="form-field">
          <label htmlFor="inv-pr-status">Status</label>
          <select id="inv-pr-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua</option>
            {PURCHASE_REQUEST_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PURCHASE_REQUEST_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-pr-building">Gedung</label>
          <select id="inv-pr-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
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

      <section className="asset-panel wr-panel" aria-labelledby="inv-pr-heading">
        <div className="asset-toolbar">
          <h2 id="inv-pr-heading">Daftar Purchase Request ({total})</h2>
        </div>
        {!result.ok ? (
          <div className="alert alert-error" role="alert">{result.message ?? "Gagal memuat purchase request."}</div>
        ) : rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Belum ada purchase request</strong>
            <p>
              {canCreate
                ? "Buat purchase request melalui form di atas."
                : "Purchase request dalam scope Anda akan tampil di sini."}
            </p>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table inv-table">
                <thead>
                  <tr>
                    <th>Nomor</th>
                    <th>Gedung</th>
                    <th>Item</th>
                    <th>Estimasi Total</th>
                    <th>Dibutuhkan</th>
                    <th>Status</th>
                    <th>Pemohon</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/inventory/purchase-requests/${row.id}`} className="wr-number">
                          {row.requestNumber}
                        </Link>
                        <small>{formatWibDateTime(row.createdAt)}</small>
                      </td>
                      <td>{row.building.name}</td>
                      <td>
                        {row.items.map((item) => (
                          <div key={item.id}>
                            <Link href={`/inventory/parts/${item.partId}`}>{item.part.code}</Link>{" "}
                            × {item.qty} {item.part.unit}
                          </div>
                        ))}
                      </td>
                      <td>{formatRupiah(row.totalEstimatedCost)}</td>
                      <td>{formatWibDate(row.neededBy)}</td>
                      <td>
                        <span className={statusClass(row.status)}>
                          {PURCHASE_REQUEST_STATUS_LABELS[row.status]}
                        </span>
                        {row.requiredRole && (
                          <small>Approver: {row.requiredRole === "BUILDING_MANAGER" ? "Building Manager" : "Chief"}</small>
                        )}
                      </td>
                      <td>{row.requestedBy.name}</td>
                      <td>
                        {row.status === "PENDING_APPROVAL" || row.status === "SUBMITTED" ? (
                          canDecide(row) ? (
                            <DecisionButtons url={`/api/inventory/purchase-requests/${row.id}/approve`} />
                          ) : (
                            <small>Menunggu persetujuan</small>
                          )
                        ) : (
                          <Link href={`/inventory/purchase-requests/${row.id}`} className="table-action">
                            Detail
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pagination" aria-label="Paginasi purchase request">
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
