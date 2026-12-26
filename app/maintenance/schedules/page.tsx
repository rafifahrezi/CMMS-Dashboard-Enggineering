import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import {
  PM_FREQUENCY_LABELS,
  PM_FREQUENCY_TYPES,
  PM_PRIORITIES,
  PM_PRIORITY_LABELS,
  PM_SCHEDULE_STATUSES,
  PM_SCHEDULE_STATUS_LABELS,
} from "@/lib/pm/rules";
import {
  parsePmScheduleListQuery,
  type PmScheduleListFilters,
} from "@/lib/pm/schemas";
import { listSchedules } from "@/lib/pm/service";
import {
  getEquipmentFamilyOptions,
  getEquipmentTypeOptions,
  getScheduleAssetOptions,
  getScheduleTemplateOptions,
  getTechnicianOptions,
} from "@/lib/pm/page-data";
import MaintenanceTabs from "../maintenance-tabs";
import { ScheduleCreateForm } from "../schedule-forms";
import {
  formatDate,
  formatFrequency,
  priorityClass,
  scheduleStatusClass,
} from "../formatters";

export const dynamic = "force-dynamic";

const DEFAULT_FILTERS: PmScheduleListFilters = {
  sort: "nextDue",
  order: "asc",
  page: 1,
  pageSize: 20,
};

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

export default async function MaintenanceSchedulesPage({ searchParams }: PageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka jadwal Maintenance."
      />
    );
  }

  const raw = await searchParams;
  const rawParams = buildParams(raw);
  const queue = rawParams.get("queue");
  rawParams.delete("queue");
  if (queue === "overdue") {
    rawParams.set("overdue", "true");
    rawParams.delete("upcoming");
  } else if (queue === "upcoming") {
    rawParams.set("upcoming", "true");
    rawParams.delete("overdue");
  }
  const parsed = parsePmScheduleListQuery(rawParams);
  const filters = parsed.ok ? parsed.filters : DEFAULT_FILTERS;
  const invalidQuery = !parsed.ok;
  const canCreate = hasPermission(auth, "pm:schedule-create");

  const [buildingsResult, listResult, families, equipmentTypes] = await Promise.all([
    lookupMasterData(auth, "buildings"),
    listSchedules(auth, filters),
    getEquipmentFamilyOptions(),
    getEquipmentTypeOptions(),
  ]);
  const buildings = buildingsResult.ok ? buildingsResult.data : [];
  const rows = listResult.ok ? listResult.data.rows : [];
  const total = listResult.ok ? listResult.data.total : 0;
  const currentPage = listResult.ok ? listResult.data.page : 1;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const from = total === 0 ? 0 : (currentPage - 1) * filters.pageSize + 1;
  const to = Math.min(currentPage * filters.pageSize, total);

  const [templates, assets, technicians] = canCreate
    ? await Promise.all([
        getScheduleTemplateOptions(),
        getScheduleAssetOptions(auth),
        getTechnicianOptions(),
      ])
    : [[], [], []];

  const hasFilters = Boolean(
    filters.q ||
      filters.status?.length ||
      filters.buildingId ||
      filters.family ||
      filters.equipmentTypeId ||
      filters.priority ||
      filters.frequencyType ||
      filters.maintenanceType ||
      filters.from ||
      filters.to ||
      filters.overdue ||
      filters.upcoming,
  );

  function pageHref(target: number, overrides?: Record<string, string | undefined>) {
    const next = new URLSearchParams(rawParams);
    next.set("page", String(target));
    if (overrides) {
      for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined) next.delete(key);
        else next.set(key, value);
      }
    }
    const query = next.toString();
    return query ? `/maintenance/schedules?${query}` : "/maintenance/schedules";
  }

  function sortHref(field: PmScheduleListFilters["sort"]) {
    return pageHref(1, {
      sort: field,
      order: filters.sort === field && filters.order === "asc" ? "desc" : "asc",
    });
  }

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> / <span aria-current="page">Schedules</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Maintenance Schedules</h1>
          <p>Monitor jadwal PM, due date, penugasan, approval, dan generasi Work Order.</p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          <Link href="/maintenance/calendar" className="secondary-button">
            Calendar
          </Link>
          <Link href="/maintenance/schedules?overdue=true" className="secondary-button">
            Overdue
          </Link>
        </div>
      </div>

      <MaintenanceTabs />

      {invalidQuery && (
        <div className="alert alert-error" role="alert">
          Parameter filter tidak valid. Menampilkan data default.
        </div>
      )}

      {canCreate && (
        <div id="create">
          <ScheduleCreateForm templates={templates} assets={assets} technicians={technicians} />
        </div>
      )}

      <form method="get" action="/maintenance/schedules" className="wr-filter-bar">
        <div className="form-field">
          <label htmlFor="pm-q">Cari</label>
          <input
            id="pm-q"
            name="q"
            type="search"
            placeholder="Kode, nama, aset..."
            defaultValue={filters.q ?? ""}
            maxLength={100}
          />
        </div>
        <div className="form-field">
          <label htmlFor="pm-status">Status</label>
          <select
            id="pm-status"
            name="status"
            defaultValue={filters.status?.length === 1 ? filters.status[0] : ""}
          >
            <option value="">Semua status</option>
            {PM_SCHEDULE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PM_SCHEDULE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-building">Gedung</label>
          <select id="pm-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua gedung</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-family">Family</label>
          <select id="pm-family" name="family" defaultValue={filters.family ?? ""}>
            <option value="">Semua family</option>
            {families.map((family) => (
              <option key={family} value={family}>
                {family}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-equipment-type">Equipment Type</label>
          <select
            id="pm-equipment-type"
            name="equipmentTypeId"
            defaultValue={filters.equipmentTypeId ?? ""}
          >
            <option value="">Semua tipe</option>
            {equipmentTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-from">Jadwal Dari</label>
          <input id="pm-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="pm-to">Jadwal Sampai</label>
          <input id="pm-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="pm-priority">Prioritas</label>
          <select id="pm-priority" name="priority" defaultValue={filters.priority ?? ""}>
            <option value="">Semua prioritas</option>
            {PM_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {PM_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-frequency">Frekuensi</label>
          <select id="pm-frequency" name="frequencyType" defaultValue={filters.frequencyType ?? ""}>
            <option value="">Semua frekuensi</option>
            {PM_FREQUENCY_TYPES.map((type) => (
              <option key={type} value={type}>
                {PM_FREQUENCY_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-queue">Queue</label>
          <select
            id="pm-queue"
            name="queue"
            defaultValue={filters.overdue ? "overdue" : filters.upcoming ? "upcoming" : ""}
          >
            <option value="">Semua</option>
            <option value="overdue">Overdue</option>
            <option value="upcoming">Upcoming</option>
          </select>
        </div>
        <input type="hidden" name="sort" value={filters.sort} />
        <input type="hidden" name="order" value={filters.order} />
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan Filter
          </button>
          <Link href="/maintenance/schedules" className="secondary-button">
            Reset
          </Link>
          <span className="form-hint">
            {from}–{to} dari {total} jadwal
          </span>
        </div>
      </form>

      <div className="asset-panel wr-panel">
        {rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Tidak ada jadwal PM</strong>
            <p>
              {hasFilters
                ? "Tidak ada data yang cocok dengan filter saat ini."
                : "Belum ada jadwal yang tercatat dalam scope Anda."}
            </p>
          </div>
        ) : (
          <div className="wr-table-wrap">
            <table className="asset-table pm-table">
              <thead>
                <tr>
                  <th>
                    <Link href={sortHref("nextDue")}>Schedule / Due</Link>
                  </th>
                  <th>Plan / Template</th>
                  <th>Asset / Building</th>
                  <th>Frekuensi</th>
                  <th>
                    <Link href={sortHref("priority")}>Prioritas</Link>
                  </th>
                  <th>
                    <Link href={sortHref("status")}>Status</Link>
                  </th>
                  <th>Teknisi</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={row.isOverdue ? "pm-row-overdue" : undefined}>
                    <td>
                      <Link href={`/maintenance/schedules/${row.id}`} className="asset-link">
                        <strong className="wr-number">{row.scheduleNumber}</strong>
                      </Link>
                      <small>
                        {formatDate(row.nextDue)}
                        {row.isOverdue ? " · OVERDUE" : row.isDueToday ? " · DUE TODAY" : ""}
                      </small>
                    </td>
                    <td>
                      <strong>{row.template.name}</strong>
                      <small>
                        {row.template.code} v{row.template.version}
                      </small>
                    </td>
                    <td>
                      <strong>
                        {row.asset.code} — {row.asset.name}
                      </strong>
                      <small>{row.building.name}</small>
                    </td>
                    <td>{formatFrequency(row.frequencyType, row.frequencyValue, PM_FREQUENCY_LABELS)}</td>
                    <td>
                      <span className={priorityClass(row.priority)}>
                        {PM_PRIORITY_LABELS[row.priority]}
                      </span>
                    </td>
                    <td>
                      <span className={scheduleStatusClass(row.status)}>
                        {PM_SCHEDULE_STATUS_LABELS[row.status]}
                      </span>
                      {row.status === "PENDING_APPROVAL" && (
                        <small>
                          {row.pendingRequiresChief ? "Chief ✓ " : ""}
                          {row.pendingRequiresBm ? "BM ✓" : ""}
                        </small>
                      )}
                    </td>
                    <td>{row.assignedTo?.name ?? "—"}</td>
                    <td>
                      <Link
                        href={`/maintenance/schedules/${row.id}`}
                        className="secondary-button wr-detail-link"
                      >
                        Detail
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div className="pm-pagination">
            <Link
              href={pageHref(Math.max(1, currentPage - 1))}
              className="secondary-button"
              aria-disabled={currentPage <= 1}
            >
              ← Sebelumnya
            </Link>
            <span>
              Halaman {currentPage} / {totalPages}
            </span>
            <Link
              href={pageHref(Math.min(totalPages, currentPage + 1))}
              className="secondary-button"
              aria-disabled={currentPage >= totalPages}
            >
              Berikutnya →
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
