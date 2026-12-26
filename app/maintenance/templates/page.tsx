import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PM_MAINTENANCE_TYPES,
  PM_MAINTENANCE_TYPE_LABELS,
  PM_TEMPLATE_STATUSES,
  PM_TEMPLATE_STATUS_LABELS,
} from "@/lib/pm/rules";
import { parsePmTemplateListQuery, type PmTemplateListFilters } from "@/lib/pm/schemas";
import { listTemplates } from "@/lib/pm/service";
import { getEquipmentTypeOptions } from "@/lib/pm/page-data";
import MaintenanceTabs from "../maintenance-tabs";
import { formatDateTime, templateStatusClass } from "../formatters";

export const dynamic = "force-dynamic";

const DEFAULT_FILTERS: PmTemplateListFilters = {
  sort: "updatedAt",
  order: "desc",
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

export default async function MaintenanceTemplatesPage({ searchParams }: PageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka checklist template."
      />
    );
  }
  const raw = await searchParams;
  const rawParams = buildParams(raw);
  const parsed = parsePmTemplateListQuery(rawParams);
  const filters = parsed.ok ? parsed.filters : DEFAULT_FILTERS;
  const invalidQuery = !parsed.ok;
  const canManage = hasPermission(auth, "pm:template-manage");

  const [types, listResult] = await Promise.all([
    getEquipmentTypeOptions(),
    listTemplates(auth, filters),
  ]);
  const rows = listResult.ok ? listResult.data.rows : [];
  const total = listResult.ok ? listResult.data.total : 0;
  const currentPage = listResult.ok ? listResult.data.page : 1;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  function pageHref(target: number) {
    const next = new URLSearchParams(rawParams);
    next.set("page", String(target));
    const query = next.toString();
    return query ? `/maintenance/templates?${query}` : "/maintenance/templates";
  }

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> / <span aria-current="page">Templates</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Checklist Templates</h1>
          <p>Kelola standar checklist, versi, dan publish template per equipment type.</p>
        </div>
        {canManage && (
          <div className="asset-header-actions">
            <Link href="/maintenance/templates/new" className="primary-button">
              + Template Baru
            </Link>
          </div>
        )}
      </div>

      <MaintenanceTabs />

      {invalidQuery && (
        <div className="alert alert-error" role="alert">
          Parameter filter tidak valid. Menampilkan data default.
        </div>
      )}

      <form method="get" action="/maintenance/templates" className="wr-filter-bar">
        <div className="form-field">
          <label htmlFor="pm-tq">Cari</label>
          <input
            id="pm-tq"
            name="q"
            type="search"
            placeholder="Kode atau nama template"
            defaultValue={filters.q ?? ""}
            maxLength={100}
          />
        </div>
        <div className="form-field">
          <label htmlFor="pm-tstatus">Status</label>
          <select id="pm-tstatus" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua status</option>
            {PM_TEMPLATE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PM_TEMPLATE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-ttype">Equipment Type</label>
          <select
            id="pm-ttype"
            name="equipmentTypeId"
            defaultValue={filters.equipmentTypeId ?? ""}
          >
            <option value="">Semua tipe</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="pm-tmt">Maintenance Type</label>
          <select
            id="pm-tmt"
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
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan Filter
          </button>
          <Link href="/maintenance/templates" className="secondary-button">
            Reset
          </Link>
          <span className="form-hint">{total} template</span>
        </div>
      </form>

      <div className="asset-panel wr-panel">
        {rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Belum ada template PM</strong>
            <p>
              {canManage
                ? "Buat template checklist pertama untuk mulai menjadwalkan PM."
                : "Template published akan muncul di sini."}
            </p>
          </div>
        ) : (
          <div className="wr-table-wrap">
            <table className="asset-table pm-table">
              <thead>
                <tr>
                  <th>Kode / Versi</th>
                  <th>Nama</th>
                  <th>Equipment Type</th>
                  <th>Tipe</th>
                  <th>Checklist</th>
                  <th>Schedules</th>
                  <th>Status</th>
                  <th>Diperbarui</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className="wr-number">{row.code}</span>
                      <small>{row.versionLabel}</small>
                    </td>
                    <td>
                      <strong>{row.name}</strong>
                      <small>{row.maintenanceType}</small>
                    </td>
                    <td>
                      {row.equipmentType.name}
                      <small>{row.equipmentType.family ?? "—"}</small>
                    </td>
                    <td>{PM_MAINTENANCE_TYPE_LABELS[row.maintenanceType]}</td>
                    <td>{row.itemCount} item</td>
                    <td>{row.scheduleCount}</td>
                    <td>
                      <span className={templateStatusClass(row.status)}>
                        {PM_TEMPLATE_STATUS_LABELS[row.status]}
                      </span>
                    </td>
                    <td>{formatDateTime(row.updatedAt)}</td>
                    <td>
                      <Link
                        href={`/maintenance/templates/${row.id}`}
                        className="secondary-button wr-detail-link"
                      >
                        {canManage && row.status === "DRAFT" ? "Edit" : "Detail"}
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
