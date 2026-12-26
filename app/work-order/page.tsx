import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  WO_PRIORITIES,
  WO_STATUSES,
  WO_TYPES,
} from "@/lib/work-orders/rules";
import {
  parseWoListQuery,
  woFiltersToSearchParams,
  type WoListFilters,
} from "@/lib/work-orders/schemas";
import { getWoStats, listWos } from "@/lib/work-orders/service";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

function isOverdue(dueAt: string | Date | null, status: string): boolean {
  return (
    Boolean(dueAt) &&
    ["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_PART", "DONE", "VERIFIED"].includes(status) &&
    new Date(dueAt as string | Date).getTime() < Date.now()
  );
}

const DEFAULT_FILTERS: WoListFilters = {
  sort: "createdAt",
  order: "desc",
  page: 1,
  pageSize: 20,
};

type WorkOrderPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function buildParams(raw: Record<string, string | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  return params;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return `${dateFormatter.format(new Date(value))} WIB`;
}

export default async function WorkOrderPage({ searchParams }: WorkOrderPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "wo:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka Work Order."
      />
    );
  }

  const raw = await searchParams;
  const rawParams = buildParams(raw);
  const parsed = parseWoListQuery(rawParams);
  const canCreate = hasPermission(auth, "wo:create");
  const canApprove = hasPermission(auth, "wo:approve");
  const canVerify = hasPermission(auth, "wo:verify");
  const canReadCost = hasPermission(auth, "wo:cost-read");
  const technicianDefault = auth.role === "TECHNICIAN";

  let filters: WoListFilters;
  if (parsed.ok) {
    filters = parsed.filters;
    if (rawParams.toString() === "") {
      filters = technicianDefault
        ? { ...filters, mine: true, sort: "dueAt", order: "asc" }
        : filters;
    }
  } else {
    filters = technicianDefault
      ? { ...DEFAULT_FILTERS, mine: true, sort: "dueAt", order: "asc" }
      : DEFAULT_FILTERS;
  }
  const invalidQuery = !parsed.ok;

  const [buildingsResult, listResult, statsResult] = await Promise.all([
    lookupMasterData(auth, "buildings"),
    listWos(auth, filters),
    getWoStats(auth),
  ]);
  const buildings = buildingsResult.ok ? buildingsResult.data : [];
  const rows = listResult.ok ? listResult.data.rows : [];
  const total = listResult.ok ? listResult.data.total : 0;
  const currentPage = listResult.ok ? listResult.data.page : 1;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const from = total === 0 ? 0 : (currentPage - 1) * filters.pageSize + 1;
  const to = Math.min(currentPage * filters.pageSize, total);
  const stats = statsResult.ok ? statsResult.data : null;

  const hasFilters = Boolean(
    filters.q ||
      filters.status ||
      filters.type ||
      filters.priority ||
      filters.buildingId ||
      filters.mine ||
      filters.overdue ||
      filters.awaitingMyApproval ||
      filters.from ||
      filters.to,
  );

  function pageHref(target: number) {
    const next = woFiltersToSearchParams({ ...filters, page: target });
    const query = next.toString();
    return query ? `/work-order?${query}` : "/work-order";
  }

  function queueHref(override: Partial<WoListFilters>) {
    const next = woFiltersToSearchParams({
      ...filters,
      status: undefined,
      mine: undefined,
      awaitingMyApproval: undefined,
      page: 1,
      ...override,
    });
    const query = next.toString();
    return query ? `/work-order?${query}` : "/work-order";
  }

  const kpis: { label: string; value: number; href: string; active?: boolean }[] = stats
    ? [
        { label: "Total", value: stats.total, href: "/work-order", active: !hasFilters },
        {
          label: "Open",
          value: stats.open,
          href: queueHref({ status: ["OPEN"] }),
          active: filters.status?.length === 1 && filters.status[0] === "OPEN",
        },
        {
          label: "Assigned",
          value: stats.assigned,
          href: queueHref({ status: ["ASSIGNED"] }),
          active: filters.status?.length === 1 && filters.status[0] === "ASSIGNED",
        },
        {
          label: "In Progress",
          value: stats.inProgress,
          href: queueHref({ status: ["IN_PROGRESS"] }),
          active: filters.status?.length === 1 && filters.status[0] === "IN_PROGRESS",
        },
        {
          label: "Menunggu Part",
          value: stats.waitingPart,
          href: queueHref({ status: ["WAITING_PART"] }),
          active: filters.status?.length === 1 && filters.status[0] === "WAITING_PART",
        },
        {
          label: "Menunggu Persetujuan",
          value: stats.pendingApproval,
          href: queueHref({ awaitingMyApproval: true }),
        },
        {
          label: "Menunggu Verifikasi",
          value: stats.pendingVerification,
          href: queueHref({ status: ["DONE"] }),
          active: filters.status?.length === 1 && filters.status[0] === "DONE",
        },
        {
          label: "Terverifikasi",
          value: stats.verified,
          href: queueHref({ status: ["VERIFIED"] }),
          active: filters.status?.length === 1 && filters.status[0] === "VERIFIED",
        },
        {
          label: "Closed",
          value: stats.closed,
          href: queueHref({ status: ["CLOSED"] }),
          active: filters.status?.length === 1 && filters.status[0] === "CLOSED",
        },
        {
          label: "Overdue",
          value: stats.overdue,
          href: queueHref({ overdue: true }),
          active: Boolean(filters.overdue),
        },
        {
          label: "Dibatalkan",
          value: stats.cancelled,
          href: queueHref({ status: ["CANCELLED"] }),
          active: filters.status?.length === 1 && filters.status[0] === "CANCELLED",
        },
      ]
    : [];

  return (
    <main id="main-content" className="asset-page wr-page wo-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Maintenance</span> / <span>Work Orders</span>
      </nav>

      <div className="page-heading asset-page-header">
        <div>
          <h1>Work Orders</h1>
          <p>Kelola eksekusi, verifikasi, persetujuan, dan penutupan Work Order.</p>
        </div>
        <div className="asset-header-actions">
          {canCreate && (
            <Link href="/work-order/new" className="primary-button">
              + Work Order Baru
            </Link>
          )}
        </div>
      </div>

      <div className="wo-kpi-grid" aria-label="Ringkasan Work Order dalam scope">
        {stats ? (
          kpis.map((kpi) => (
            <Link
              key={kpi.label}
              href={kpi.href}
              className={`wo-kpi ${kpi.active ? "wo-kpi-active" : ""}`}
              aria-current={kpi.active ? "page" : undefined}
            >
              <span>{kpi.label}</span>
              <strong>{kpi.value}</strong>
            </Link>
          ))
        ) : (
          <div className="alert alert-error" role="alert">
            Ringkasan Work Order belum dapat dimuat.
          </div>
        )}
      </div>

      <div className="wr-view-tabs" role="navigation" aria-label="Antrean Work Order">
        <Link href="/work-order" className={`wr-view-tab ${!filters.mine && !filters.awaitingMyApproval && !filters.overdue ? "active" : ""}`}>
          Semua
        </Link>
        <Link
          href={queueHref({ mine: true })}
          className={`wr-view-tab ${filters.mine ? "active" : ""}`}
        >
          Ditugaskan ke Saya
        </Link>
        {canApprove && (
          <Link
            href={queueHref({ awaitingMyApproval: true })}
            className={`wr-view-tab ${filters.awaitingMyApproval ? "active" : ""}`}
          >
            Menunggu Persetujuan Saya
          </Link>
        )}
        {canVerify && (
          <Link
            href={queueHref({ status: ["DONE"] })}
            className={`wr-view-tab ${filters.status?.length === 1 && filters.status[0] === "DONE" ? "active" : ""}`}
          >
            Menunggu Verifikasi
          </Link>
        )}
        <Link
          href={queueHref({ overdue: true })}
          className={`wr-view-tab ${filters.overdue ? "active" : ""}`}
        >
          Terlambat
        </Link>
      </div>

      <form className="wr-filter-bar" action="/work-order" method="get">
        <div className="form-field">
          <label htmlFor="wo-q">Cari</label>
          <input
            id="wo-q"
            name="q"
            type="search"
            defaultValue={filters.q ?? ""}
            placeholder="Nomor WO, judul, atau kode aset..."
            maxLength={100}
          />
        </div>
        <div className="form-field">
          <label htmlFor="wo-status">Status</label>
          <select id="wo-status" name="status" defaultValue={filters.status?.join(",") ?? ""}>
            <option value="">Semua status</option>
            {WO_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wo-type">Tipe</label>
          <select id="wo-type" name="type" defaultValue={filters.type ?? ""}>
            <option value="">Semua tipe</option>
            {WO_TYPES.map((type) => (
              <option key={type} value={type}>
                {TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wo-priority">Prioritas</label>
          <select id="wo-priority" name="priority" defaultValue={filters.priority ?? ""}>
            <option value="">Semua prioritas</option>
            {WO_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {PRIORITY_LABELS[priority]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wo-building">Gedung</label>
          <select id="wo-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua gedung</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wo-sort">Urutkan</label>
          <select id="wo-sort" name="sort" defaultValue={filters.sort}>
            <option value="createdAt">Dibuat</option>
            <option value="dueAt">Tenggat</option>
            <option value="priority">Prioritas</option>
            <option value="status">Status</option>
          </select>
        </div>
        {filters.mine && <input type="hidden" name="mine" value="true" />}
        {filters.awaitingMyApproval && (
          <input type="hidden" name="awaitingMyApproval" value="true" />
        )}
        {filters.overdue && <input type="hidden" name="overdue" value="true" />}
        <input type="hidden" name="order" value={filters.order} />
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan
          </button>
          {hasFilters && (
            <Link href="/work-order" className="secondary-button">
              Reset
            </Link>
          )}
        </div>
      </form>

      {invalidQuery && (
        <div className="alert alert-error" role="alert">
          Parameter filter tidak valid. Menampilkan tampilan default.
        </div>
      )}

      <section className="asset-panel wr-panel" aria-labelledby="wo-list-heading">
        <div className="asset-toolbar">
          <div>
            <h2 id="wo-list-heading">Daftar Work Order</h2>
            <p>
              Menampilkan {from}–{to} dari {total} Work Order dalam scope akses Anda
            </p>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="wr-empty">
            <strong>
              {hasFilters ? "Tidak ada hasil yang sesuai." : "Belum ada Work Order."}
            </strong>
            <p>
              {hasFilters
                ? "Ubah atau hapus filter untuk melihat Work Order lain."
                : "Belum ada Work Order dalam scope akses Anda."}
            </p>
            <div className="wr-empty-actions">
              {hasFilters && (
                <Link href="/work-order" className="secondary-button">
                  Reset filter
                </Link>
              )}
              {canCreate && (
                <Link href="/work-order/new" className="primary-button">
                  Buat Work Order
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="table-wrap wr-table-wrap" role="region" aria-label="Daftar Work Order" tabIndex={0}>
            <table className="data-table wr-table">
              <thead>
                <tr>
                  <th scope="col">WO / Judul</th>
                  <th scope="col">Aset / Lokasi</th>
                  <th scope="col">Tipe</th>
                  <th scope="col">Prioritas</th>
                  <th scope="col">Status</th>
                  <th scope="col">Petugas</th>
                  <th scope="col">Tenggat</th>
                  {canReadCost && <th scope="col">Estimasi</th>}
                  <th scope="col">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const overdue = isOverdue(row.dueAt, row.status);
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/work-order/${row.id}`} className="wr-number">
                          {row.woNumber}
                        </Link>
                        <div className="wr-desc-clamp">{row.title}</div>
                        {row.wr && <small className="wr-requester">dari {row.wr.wrNumber}</small>}
                      </td>
                      <td>
                        <div>
                          {row.asset.code} — {row.asset.name}
                        </div>
                        <small>
                          {row.building.name} · {row.asset.floor.name}
                          {row.asset.room ? ` · ${row.asset.room.name}` : ""}
                        </small>
                      </td>
                      <td>{TYPE_LABELS[row.type]}</td>
                      <td>
                        <span className={`wr-badge wr-priority-${row.priority.toLowerCase()}`}>
                          {row.priority === "CRITICAL" ? "⚠ " : ""}
                          {PRIORITY_LABELS[row.priority]}
                        </span>
                      </td>
                      <td>
                        <span className={`wr-badge wo-status-${row.status.toLowerCase()}`}>
                          {STATUS_LABELS[row.status]}
                        </span>
                        {overdue && <small className="wo-overdue">Terlambat</small>}
                      </td>
                      <td>{row.assignee?.name ?? "Belum ditugaskan"}</td>
                      <td>{formatDate(row.dueAt)}</td>
                      {canReadCost && (
                        <td>
                          {"estimatedCost" in row && row.estimatedCost
                            ? `Rp ${row.estimatedCost}`
                            : "—"}
                        </td>
                      )}
                      <td>
                        <Link href={`/work-order/${row.id}`} className="secondary-button wr-detail-link">
                          Detail
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="pagination-bar">
            <span>
              Halaman {currentPage} dari {totalPages}
            </span>
            <div className="pagination-actions">
              {currentPage > 1 ? (
                <Link href={pageHref(currentPage - 1)} className="secondary-button">
                  Sebelumnya
                </Link>
              ) : (
                <span className="secondary-button pagination-disabled" aria-disabled="true">
                  Sebelumnya
                </span>
              )}
              {currentPage < totalPages ? (
                <Link href={pageHref(currentPage + 1)} className="secondary-button">
                  Berikutnya
                </Link>
              ) : (
                <span className="secondary-button pagination-disabled" aria-disabled="true">
                  Berikutnya
                </span>
              )}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
