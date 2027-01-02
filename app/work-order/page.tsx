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

const BADGE_BASE =
  "inline-flex items-center justify-center whitespace-nowrap rounded-md px-2.5 py-1 text-[12px] font-semibold uppercase leading-[1.2] tracking-[0.02em]";
const TYPE_BADGE = "bg-[#e0f2fe] text-[#0369a1]";
const PRIORITY_BADGE: Record<string, string> = {
  LOW: "bg-[#f1f5f9] text-[#475569]",
  MEDIUM: "bg-[#e0f2fe] text-[#0369a1]",
  HIGH: "bg-[#fef3c7] text-[#b45309]",
  CRITICAL: "bg-[#fee2e2] text-[#b91c1c]",
};
const STATUS_BADGE: Record<string, string> = {
  OPEN: "bg-[#f1f5f9] text-[#475569]",
  ASSIGNED: "bg-[#e0f2fe] text-[#0369a1]",
  IN_PROGRESS: "bg-[#fef3c7] text-[#b45309]",
  WAITING_PART: "bg-[#ffedd5] text-[#c2410c]",
  DONE: "bg-[#e0f2fe] text-[#0369a1]",
  VERIFIED: "bg-[#d1fae5] text-[#047857]",
  CLOSED: "bg-[#f1f5f9] text-[#475569]",
  CANCELLED: "bg-[#fee2e2] text-[#b91c1c]",
};
const TH_CLASS =
  "whitespace-nowrap px-5 py-3.5 text-left text-[13px] font-semibold text-[#4b5563]";
const TD_CLASS =
  "whitespace-nowrap px-5 py-4 align-middle text-[14px] text-[#111827]";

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
      <nav className="breadcrumb text-[13px]!" aria-label="Breadcrumb">
        <span>Maintenance</span> / <span>Work Orders</span>
      </nav>

      <div className="page-heading asset-page-header [&_h1]:text-[22px]! max-md:[&_h1]:text-[20px]! [&_p]:text-[15px]!">
        <div>
          <h1>Work Orders</h1>
          <p>Kelola eksekusi, verifikasi, persetujuan, dan penutupan Work Order.</p>
        </div>
        <div className="asset-header-actions">
          {canCreate && (
            <Link href="/work-order/new" className="primary-button text-[14px]!">
              + Work Order Baru
            </Link>
          )}
        </div>
      </div>

      <div
        className="wo-kpi-grid [&_span]:text-[12px]! [&_strong]:text-[22px]!"
        aria-label="Ringkasan Work Order dalam scope"
      >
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
          <div className="alert alert-error text-[13px]!" role="alert">
            Ringkasan Work Order belum dapat dimuat.
          </div>
        )}
      </div>

      <div
        className="wr-view-tabs [&_.wr-view-tab]:text-[13px]!"
        role="navigation"
        aria-label="Antrean Work Order"
      >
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

      <form
        className="wr-filter-bar [&_label]:text-[12px]! [&_input]:text-[14px]! [&_select]:text-[14px]! [&_.primary-button]:text-[14px]! [&_.secondary-button]:text-[14px]!"
        action="/work-order"
        method="get"
      >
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
        <div className="alert alert-error text-[13px]!" role="alert">
          Parameter filter tidak valid. Menampilkan tampilan default.
        </div>
      )}

      <section
        className="md:overflow-hidden md:rounded-xl md:border md:border-[#e5e7eb] md:bg-white md:shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
        aria-labelledby="wo-list-heading"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 md:px-5 md:pt-4">
          <div>
            <h2 id="wo-list-heading" className="text-[16px] font-bold text-[#111827]">
              Daftar Work Order
            </h2>
            <p className="mt-1 text-[12px] text-[#6b7280]">
              Menampilkan {from}–{to} dari {total} Work Order dalam scope akses Anda
            </p>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <strong className="mb-1.5 block text-[16px] text-[#111827]">
              {hasFilters ? "Tidak ada hasil yang sesuai." : "Belum ada Work Order."}
            </strong>
            <p className="text-[13px] text-[#6b7280]">
              {hasFilters
                ? "Ubah atau hapus filter untuk melihat Work Order lain."
                : "Belum ada Work Order dalam scope akses Anda."}
            </p>
            <div className="mt-3.5 flex justify-center gap-2">
              {hasFilters && (
                <Link href="/work-order" className="secondary-button text-[14px]!">
                  Reset filter
                </Link>
              )}
              {canCreate && (
                <Link href="/work-order/new" className="primary-button text-[14px]!">
                  Buat Work Order
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <ul className="flex flex-col gap-4 md:hidden" aria-label="Daftar Work Order">
              {rows.map((row) => {
                const overdue = isOverdue(row.dueAt, row.status);
                return (
                  <li key={row.id}>
                    <Link
                      href={`/work-order/${row.id}`}
                      className="flex flex-col gap-2 rounded-2xl border border-[#e2e8f0] bg-white px-5 py-[18px] text-inherit no-underline shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition duration-150 hover:border-[#cbd5e1] hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)] active:scale-[0.99]"
                    >
                      <div className="mb-0.5 flex items-center justify-between gap-3">
                        <span className="text-[14px] font-bold tracking-[-0.01em] text-[#0284c7]">
                          {row.woNumber}
                        </span>
                        <span className={`${BADGE_BASE} ${STATUS_BADGE[row.status] ?? ""}`}>
                          {STATUS_LABELS[row.status]}
                        </span>
                      </div>
                      <h3 className="m-0! text-[18px]! leading-[1.35] font-bold tracking-[-0.015em] text-[#0f172a]">
                        {row.title}
                      </h3>
                      <p className="m-0 text-[14px] leading-[1.4] text-[#64748b]">
                        Lokasi: {row.asset.code} • {row.building.name} ·{" "}
                        {row.asset.floor.name}
                        {row.asset.room ? ` · ${row.asset.room.name}` : ""}
                      </p>
                      <p
                        className={
                          overdue
                            ? "m-0 mt-0.5 text-[13.5px] leading-[1.4] font-medium text-[#dc2626]"
                            : "m-0 mt-0.5 text-[13.5px] leading-[1.4] font-medium text-[#dc2626]"
                        }
                      >
                        Tenggat: {formatDate(row.dueAt)}
                        {overdue ? " • Terlambat" : ""}
                      </p>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div
              className="hidden overflow-x-auto md:block"
              role="region"
              aria-label="Daftar Work Order"
              tabIndex={0}
            >
              <table className="w-full min-w-[980px] border-collapse text-left">
              <thead className="border-b border-[#e5e7eb] bg-[#f9fafb]">
                <tr>
                  <th scope="col" className={TH_CLASS}>Nomor WO</th>
                  <th scope="col" className={TH_CLASS}>Judul &amp; Aset</th>
                  <th scope="col" className={TH_CLASS}>Tipe</th>
                  <th scope="col" className={TH_CLASS}>Prioritas</th>
                  <th scope="col" className={TH_CLASS}>Status</th>
                  <th scope="col" className={TH_CLASS}>Petugas</th>
                  <th scope="col" className={TH_CLASS}>Jatuh Tempo</th>
                  {canReadCost && <th scope="col" className={TH_CLASS}>Estimasi Biaya</th>}
                  <th scope="col" className={TH_CLASS}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const overdue = isOverdue(row.dueAt, row.status);
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-[#e5e7eb] transition-colors last:border-b-0 hover:bg-[#f8fafc]"
                    >
                      <td className={TD_CLASS}>
                        <Link
                          href={`/work-order/${row.id}`}
                          className="font-semibold text-[#0284c7] hover:underline"
                        >
                          {row.woNumber}
                        </Link>
                      </td>
                      <td className={TD_CLASS}>
                        <div className="flex flex-col gap-[3px]">
                          <span className="block max-w-[360px] truncate text-[14px] font-semibold text-[#111827]">
                            {row.title}
                          </span>
                          <span className="text-[12px] text-[#6b7280]">
                            {row.asset.code} — {row.asset.name}
                          </span>
                          <span className="text-[12px] text-[#6b7280]">
                            {row.building.name} · {row.asset.floor.name}
                            {row.asset.room ? ` · ${row.asset.room.name}` : ""}
                            {row.wr ? ` · dari ${row.wr.wrNumber}` : ""}
                          </span>
                        </div>
                      </td>
                      <td className={TD_CLASS}>
                        <span className={`${BADGE_BASE} ${TYPE_BADGE}`}>
                          {TYPE_LABELS[row.type]}
                        </span>
                      </td>
                      <td className={TD_CLASS}>
                        <span className={`${BADGE_BASE} ${PRIORITY_BADGE[row.priority] ?? ""}`}>
                          {row.priority === "CRITICAL" ? "⚠ " : ""}
                          {PRIORITY_LABELS[row.priority]}
                        </span>
                      </td>
                      <td className={TD_CLASS}>
                        <span className={`${BADGE_BASE} ${STATUS_BADGE[row.status] ?? ""}`}>
                          {STATUS_LABELS[row.status]}
                        </span>
                      </td>
                      <td className={`${TD_CLASS} font-medium text-[#4b5563]`}>
                        {row.assignee?.name ?? "Belum ditugaskan"}
                      </td>
                      <td
                        className={
                          overdue
                            ? `${TD_CLASS} font-medium text-[#dc2626]`
                            : `${TD_CLASS} text-[#4b5563]`
                        }
                      >
                        {formatDate(row.dueAt)}
                        {overdue ? " (Terlambat)" : ""}
                      </td>
                      {canReadCost && (
                        <td className={`${TD_CLASS} font-bold tabular-nums`}>
                          {"estimatedCost" in row && row.estimatedCost
                            ? `Rp ${row.estimatedCost}`
                            : "—"}
                        </td>
                      )}
                      <td className={TD_CLASS}>
                        <Link
                          href={`/work-order/${row.id}`}
                          className="inline-flex items-center rounded-md border border-[#e5e7eb] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#4b5563] transition-colors hover:bg-[#f8fafc]"
                        >
                          Detail
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e5e7eb] px-0 py-3.5 text-[13px] text-[#6b7280] md:px-5">
            <span>
              Halaman {currentPage} dari {totalPages}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {currentPage > 1 ? (
                <Link href={pageHref(currentPage - 1)} className="secondary-button text-[14px]!">
                  Sebelumnya
                </Link>
              ) : (
                <span
                  className="secondary-button pagination-disabled text-[14px]!"
                  aria-disabled="true"
                >
                  Sebelumnya
                </span>
              )}
              {currentPage < totalPages ? (
                <Link href={pageHref(currentPage + 1)} className="secondary-button text-[14px]!">
                  Berikutnya
                </Link>
              ) : (
                <span
                  className="secondary-button pagination-disabled text-[14px]!"
                  aria-disabled="true"
                >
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
