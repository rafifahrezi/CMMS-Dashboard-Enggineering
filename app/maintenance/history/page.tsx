import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import {
  PM_MAINTENANCE_TYPES,
  PM_MAINTENANCE_TYPE_LABELS,
  PM_PRIORITY_LABELS,
} from "@/lib/pm/rules";
import {
  parsePmHistoryListQuery,
  type PmHistoryListFilters,
} from "@/lib/pm/schemas";
import { listMaintenanceHistory } from "@/lib/pm/service";
import MaintenanceTabs from "../maintenance-tabs";
import { formatDate, formatDateTime, priorityClass } from "../formatters";

export const dynamic = "force-dynamic";

const DEFAULT_FILTERS: PmHistoryListFilters = { page: 1, pageSize: 20 };

type PageProps = {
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

export default async function MaintenanceHistoryPage({ searchParams }: PageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka riwayat Maintenance."
      />
    );
  }
  const raw = await searchParams;
  const rawParams = buildParams(raw);
  const parsed = parsePmHistoryListQuery(rawParams);
  const filters = parsed.ok ? parsed.filters : DEFAULT_FILTERS;
  const invalidQuery = !parsed.ok;

  const [buildingsResult, listResult] = await Promise.all([
    lookupMasterData(auth, "buildings"),
    listMaintenanceHistory(auth, filters),
  ]);
  const buildings = buildingsResult.ok ? buildingsResult.data : [];
  const rows = listResult.ok ? listResult.data.rows : [];
  const total = listResult.ok ? listResult.data.total : 0;
  const currentPage = listResult.ok ? listResult.data.page : 1;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const from = total === 0 ? 0 : (currentPage - 1) * filters.pageSize + 1;
  const to = Math.min(currentPage * filters.pageSize, total);

  function pageHref(target: number) {
    const next = new URLSearchParams(rawParams);
    next.set("page", String(target));
    const query = next.toString();
    return query ? `/maintenance/history?${query}` : "/maintenance/history";
  }

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> / <span aria-current="page">History</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Maintenance History</h1>
          <p>
            Riwayat eksekusi otoritatif dari Work Order PM: jadwal, template, aset, teknisi, dan
            waktu penyelesaian.
          </p>
        </div>
      </div>

      <MaintenanceTabs />

      {invalidQuery && (
        <div className="alert alert-error" role="alert">
          Parameter filter tidak valid. Menampilkan data default.
        </div>
      )}

      <form method="get" action="/maintenance/history" className="wr-filter-bar">
        <div className="form-field">
          <label htmlFor="pm-hq">Cari</label>
          <input
            id="pm-hq"
            name="q"
            type="search"
            placeholder="WO, judul, aset, template"
            defaultValue={filters.q ?? ""}
            maxLength={100}
          />
        </div>
        <div className="form-field">
          <label htmlFor="pm-hb">Gedung</label>
          <select id="pm-hb" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua gedung</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-hmt">Maintenance Type</label>
          <select
            id="pm-hmt"
            name="maintenanceType"
            defaultValue={filters.maintenanceType ?? ""}
          >
            <option value="">Semua tipe</option>
            {PM_MAINTENANCE_TYPES.map((type) => (
              <option key={type} value={type}>
                {PM_MAINTENANCE_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-hs">Status WO</label>
          <select id="pm-hs" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua status</option>
            {[
              "OPEN",
              "ASSIGNED",
              "IN_PROGRESS",
              "WAITING_PART",
              "DONE",
              "VERIFIED",
              "CLOSED",
              "CANCELLED",
            ].map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-hfrom">PM Due Dari</label>
          <input id="pm-hfrom" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="pm-hto">PM Due Sampai</label>
          <input id="pm-hto" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan Filter
          </button>
          <Link href="/maintenance/history" className="secondary-button">
            Reset
          </Link>
          <span className="form-hint">
            {from}–{to} dari {total} WO
          </span>
        </div>
      </form>

      <div className="asset-panel wr-panel">
        {rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Belum ada riwayat maintenance</strong>
            <p>Work Order PM yang dihasilkan atau selesai akan muncul di sini.</p>
          </div>
        ) : (
          <div className="wr-table-wrap">
            <table className="asset-table pm-table">
              <thead>
                <tr>
                  <th>WO</th>
                  <th>Schedule / Template</th>
                  <th>Asset / Building</th>
                  <th>Teknisi</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>PM Due</th>
                  <th>Selesai</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const onTime =
                    row.doneAt && row.pmDueDate
                      ? new Date(row.doneAt).getTime() <= new Date(row.pmDueDate).getTime()
                      : null;
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/work-order/${row.id}`} className="asset-link">
                          <strong className="wr-number">{row.woNumber}</strong>
                        </Link>
                        <small>{row.title}</small>
                      </td>
                      <td>
                        <Link href={`/maintenance/schedules/${row.pmScheduleId}`} className="asset-link">
                          <strong className="wr-number">{row.scheduleNumber}</strong>
                        </Link>
                        <small>
                          {row.template
                            ? `${row.template.code} v${row.template.version} · ${PM_MAINTENANCE_TYPE_LABELS[row.template.maintenanceType]}`
                            : row.pmTemplateVersion ?? "—"}
                        </small>
                      </td>
                      <td>
                        <strong>
                          {row.asset.code} — {row.asset.name}
                        </strong>
                        <small>{row.building.name}</small>
                      </td>
                      <td>{row.assignee?.name ?? "—"}</td>
                      <td>
                        <span className={priorityClass(row.priority)}>
                          {PM_PRIORITY_LABELS[row.priority as keyof typeof PM_PRIORITY_LABELS] ??
                            row.priority}
                        </span>
                      </td>
                      <td>
                        {row.status}
                        {onTime !== null && (
                          <small>{onTime ? "On-time" : "Late"}</small>
                        )}
                      </td>
                      <td>{formatDate(row.pmDueDate)}</td>
                      <td>{row.doneAt ? formatDateTime(row.doneAt) : "—"}</td>
                      <td>
                        <Link
                          href={`/work-order/${row.id}`}
                          className="secondary-button wr-detail-link"
                        >
                          Detail WO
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
          <div className="pm-pagination">
            <Link href={pageHref(Math.max(1, currentPage - 1))} className="secondary-button">
              ← Sebelumnya
            </Link>
            <span>
              Halaman {currentPage} / {totalPages}
            </span>
            <Link href={pageHref(Math.min(totalPages, currentPage + 1))} className="secondary-button">
              Berikutnya →
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
