import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import {
  parseWrListQuery,
  wrFiltersToSearchParams,
  type WrListFilters,
} from "@/lib/work-requests/schemas";
import {
  WR_PRIORITIES,
  WR_STATUSES,
  type WrPriority,
  type WrStatus,
} from "@/lib/work-requests/rules";
import { listWrs } from "@/lib/work-requests/service";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

const STATUS_LABELS: Record<WrStatus, string> = {
  NEW: "Baru",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  MERGED: "Digabung",
  CONVERTED: "Dikonversi ke WO",
};

const PRIORITY_LABELS: Record<WrPriority, string> = {
  LOW: "Rendah",
  MEDIUM: "Sedang",
  HIGH: "Tinggi",
  CRITICAL: "Kritis",
};

const SORT_LABELS: Record<string, string> = {
  createdAt: "Tanggal dibuat",
  priority: "Prioritas",
  status: "Status",
};

const DEFAULT_FILTERS: WrListFilters = {
  sort: "createdAt",
  order: "desc",
  page: 1,
  pageSize: 20,
};

type WorkRequestPageProps = {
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

function StatusPill({ status }: { status: WrStatus }) {
  return (
    <span className={`wrx-pill wrx-status-${status.toLowerCase()}`}>
      <span className="wrx-dot" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  );
}

function PriorityBadge({ priority }: { priority: WrPriority }) {
  return (
    <span className={`wrx-priority wrx-priority-${priority.toLowerCase()}`}>
      <span className="wrx-dot" aria-hidden="true" />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

export default async function WorkRequestPage({ searchParams }: WorkRequestPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "wr:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka Work Request."
      />
    );
  }

  const raw = await searchParams;
  const rawParams = buildParams(raw);
  const parsed = parseWrListQuery(rawParams);
  const canTriage = hasPermission(auth, "wr:triage");
  let filters: WrListFilters;
  if (parsed.ok) {
    filters = parsed.filters;
    if (rawParams.toString() === "") {
      filters = canTriage
        ? { ...filters, status: "NEW", sort: "priority", order: "desc" }
        : { ...filters, mine: true };
    }
  } else {
    filters = canTriage
      ? { ...DEFAULT_FILTERS, status: "NEW", sort: "priority", order: "desc" }
      : { ...DEFAULT_FILTERS, mine: true };
  }
  const invalidQuery = !parsed.ok;
  const mineView = Boolean(filters.mine);
  const reviewView = canTriage && !mineView && filters.status === "NEW" && filters.sort === "priority";
  const reviewTabActive = reviewView;
  const allTabActive = !mineView && !reviewView;

  const [buildingsResult, floorsResult, roomsResult, listResult] = await Promise.all([
    lookupMasterData(auth, "buildings"),
    filters.buildingId
      ? lookupMasterData(auth, "floors", {
          parentId: filters.buildingId,
          includeId: filters.floorId,
        })
      : Promise.resolve({ ok: true as const, data: [] }),
    filters.floorId
      ? lookupMasterData(auth, "rooms", {
          parentId: filters.floorId,
          includeId: filters.roomId,
        })
      : Promise.resolve({ ok: true as const, data: [] }),
    listWrs(auth, filters),
  ]);

  const buildings = buildingsResult.ok ? buildingsResult.data : [];
  const floors = floorsResult.ok ? floorsResult.data : [];
  const rooms = roomsResult.ok ? roomsResult.data : [];
  const rows = listResult.ok ? listResult.data.rows : [];
  const total = listResult.ok ? listResult.data.total : 0;
  const currentPage = listResult.ok ? listResult.data.page : 1;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const from = total === 0 ? 0 : (currentPage - 1) * filters.pageSize + 1;
  const to = Math.min(currentPage * filters.pageSize, total);

  const canCreate = hasPermission(auth, "wr:create");
  const canExport = hasPermission(auth, "wr:export");
  const hasFilters = Boolean(
    filters.q ||
      filters.status ||
      filters.priority ||
      filters.buildingId ||
      filters.floorId ||
      filters.roomId ||
      filters.mine ||
      filters.from ||
      filters.to,
  );

  function pageHref(target: number) {
    const next = wrFiltersToSearchParams({ ...filters, page: target });
    const query = next.toString();
    return query ? `/work-request?${query}` : "/work-request";
  }

  const exportQuery = wrFiltersToSearchParams({ ...filters, page: 1 }).toString();
  const exportHref = `/api/work-requests/export${exportQuery ? `?${exportQuery}` : ""}`;
  const defaultViewHref = canTriage
    ? "/work-request?status=NEW&sort=priority&order=desc"
    : "/work-request?mine=true";

  return (
    <main id="main-content" className="asset-page wr-page wrx-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Engineering</span> / <span>Work Request</span>
      </nav>
      <header className="wrx-page-head">
        <div>
          <h1>Work Request</h1>
          <p>Kelola dan pantau permintaan layanan engineering.</p>
        </div>
        <div className="wrx-head-actions">
          {canExport && (
            <a
              href={exportHref}
              className="secondary-button"
              aria-label="Export daftar Work Request ke CSV"
            >
              Export CSV
            </a>
          )}
          {canCreate && (
            <Link href="/work-request/new" className="primary-button">
              Buat Work Request
            </Link>
          )}
        </div>
      </header>

      <div className="wrx-toolbar">
        <div className="wr-view-tabs wrx-tabs" role="navigation" aria-label="Tampilan daftar">
          {canTriage && (
            <Link
              href={defaultViewHref}
              className={`wr-view-tab ${reviewTabActive ? "active" : ""}`}
              aria-current={reviewTabActive ? "page" : undefined}
            >
              Antrean Review
            </Link>
          )}
          <Link
            href="/work-request?mine=true"
            className={`wr-view-tab ${mineView ? "active" : ""}`}
            aria-current={mineView ? "page" : undefined}
          >
            Laporan Saya
          </Link>
          <Link
            href="/work-request?status=&sort=createdAt&order=desc"
            className={`wr-view-tab ${allTabActive ? "active" : ""}`}
            aria-current={allTabActive ? "page" : undefined}
          >
            Semua
          </Link>
        </div>
      </div>

      <form className="wr-filter-bar wrx-filter-bar" action="/work-request" method="get">
        <div className="form-field wrx-filter-search">
          <label htmlFor="wr-q">Cari</label>
          <input
            id="wr-q"
            name="q"
            type="search"
            defaultValue={filters.q ?? ""}
            placeholder="Deskripsi atau catatan lokasi..."
            maxLength={100}
          />
        </div>
        <div className="form-field">
          <label htmlFor="wr-status">Status</label>
          <select id="wr-status" name="status" defaultValue={filters.status ?? ""}>
            <option value="">Semua status</option>
            {WR_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wr-priority">Prioritas</label>
          <select id="wr-priority" name="priority" defaultValue={filters.priority ?? ""}>
            <option value="">Semua prioritas</option>
            {WR_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {PRIORITY_LABELS[priority]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wr-building">Gedung</label>
          <select id="wr-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua gedung</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wr-floor">Lantai</label>
          <select id="wr-floor" name="floorId" defaultValue={filters.floorId ?? ""}>
            <option value="">Semua lantai</option>
            {floors.map((floor) => (
              <option key={floor.id} value={floor.id}>
                {floor.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wr-room">Ruang</label>
          <select id="wr-room" name="roomId" defaultValue={filters.roomId ?? ""}>
            <option value="">Semua ruang</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wr-from">Dari tanggal</label>
          <input id="wr-from" name="from" type="date" defaultValue={filters.from ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="wr-to">Sampai tanggal</label>
          <input id="wr-to" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="wr-sort">Urutkan</label>
          <select id="wr-sort" name="sort" defaultValue={filters.sort}>
            {Object.entries(SORT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="wr-order">Arah</label>
          <select id="wr-order" name="order" defaultValue={filters.order}>
            <option value="desc">Turun</option>
            <option value="asc">Naik</option>
          </select>
        </div>
        <div className="form-field wr-check-field wrx-check-field">
          <label htmlFor="wr-mine">
            <input id="wr-mine" name="mine" type="checkbox" value="true" defaultChecked={filters.mine} />{" "}
            Hanya laporan saya
          </label>
        </div>
        <input type="hidden" name="pageSize" value={filters.pageSize} />
        <div className="wr-filter-actions wrx-filter-actions">
          <button type="submit" className="primary-button">
            Terapkan
          </button>
          {hasFilters && (
            <Link href="/work-request" className="secondary-button">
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

      <section className="wrx-card wrx-list-card" aria-labelledby="wr-list-heading">
        <div className="wrx-list-head">
          <div>
            <h2 id="wr-list-heading">Daftar Work Request</h2>
            <p>
              Menampilkan {from}–{to} dari {total} permintaan dalam scope akses Anda
            </p>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="wr-empty wrx-empty">
            <strong>{hasFilters ? "Tidak ada permintaan yang cocok dengan filter" : "Belum ada Work Request"}</strong>
            <p>
              {hasFilters
                ? "Ubah atau hapus filter untuk melihat permintaan lain."
                : "Belum ada permintaan dalam scope akses Anda."}
            </p>
            <div className="wr-empty-actions">
              {hasFilters && (
                <Link href="/work-request" className="secondary-button">
                  Hapus filter
                </Link>
              )}
              {canCreate && (
                <Link href="/work-request/new" className="primary-button">
                  Buat Work Request
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="wrx-table-wrap" role="region" aria-label="Daftar Work Request" tabIndex={0}>
              <table className="wrx-table">
                <thead>
                  <tr>
                    <th scope="col">Permintaan</th>
                    <th scope="col">Lokasi / Aset</th>
                    <th scope="col">Status</th>
                    <th scope="col">Prioritas</th>
                    <th scope="col">Peninjau</th>
                    <th scope="col">Diajukan / Diperbarui</th>
                    <th scope="col">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const reviewer =
                      "triagedBy" in row ? row.triagedBy?.name ?? "Belum ditugaskan" : "Belum ditugaskan";
                    return (
                      <tr key={row.id}>
                        <td>
                          <div className="wrx-row-title">
                            <Link href={`/work-request/${row.id}`} className="wr-number wrx-wr-number wrx-num">
                              {row.wrNumber}
                            </Link>
                            {row.convertedWoId !== null && (
                              <Link href={`/work-order/${row.convertedWoId}`} className="wrx-linked">
                                WO #{row.convertedWoId}
                              </Link>
                            )}
                          </div>
                          <div className="wr-desc-clamp wrx-desc-clamp">{row.description}</div>
                          <small className="wr-requester">oleh {row.requester.name}</small>
                        </td>
                        <td>
                          <div className="wrx-loc-primary">{row.building.name}</div>
                          <small className="wrx-loc-meta">
                            {row.floor.name}
                            {row.room ? ` · ${row.room.name}` : ""}
                          </small>
                          <small className="wrx-loc-meta">
                            {row.asset ? `Aset ${row.asset.code} — ${row.asset.name}` : "Tidak terkait aset"}
                          </small>
                        </td>
                        <td>
                          <StatusPill status={row.status} />
                        </td>
                        <td>
                          <PriorityBadge priority={row.priority} />
                        </td>
                        <td>{reviewer}</td>
                        <td>
                          <span className="wrx-num wrx-date">
                            {dateFormatter.format(new Date(row.createdAt))} WIB
                          </span>
                          <small className="wrx-num wrx-loc-meta">
                            Diperbarui {dateFormatter.format(new Date(row.updatedAt))} WIB
                          </small>
                        </td>
                        <td>
                          <Link href={`/work-request/${row.id}`} className="secondary-button wrx-row-action">
                            Detail
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="wrx-cards" aria-label="Ringkasan Work Request">
              {rows.map((row) => {
                const reviewer =
                  "triagedBy" in row ? row.triagedBy?.name ?? "Belum ditugaskan" : "Belum ditugaskan";
                return (
                  <li key={row.id} className="wrx-mobile-card">
                    <div className="wrx-mobile-card-top">
                      <Link href={`/work-request/${row.id}`} className="wr-number wrx-wr-number wrx-num">
                        {row.wrNumber}
                      </Link>
                      <StatusPill status={row.status} />
                    </div>
                    <p className="wrx-mobile-desc">{row.description}</p>
                    <div className="wrx-mobile-meta">
                      <span>
                        {row.building.name} · {row.floor.name}
                        {row.room ? ` · ${row.room.name}` : ""}
                      </span>
                      <span>{row.asset ? `Aset ${row.asset.code} — ${row.asset.name}` : "Tidak terkait aset"}</span>
                      <span>Peninjau: {reviewer}</span>
                      <span className="wrx-num">{dateFormatter.format(new Date(row.createdAt))} WIB</span>
                      <span className="wrx-num">Diperbarui {dateFormatter.format(new Date(row.updatedAt))} WIB</span>
                    </div>
                    <div className="wrx-mobile-card-foot">
                      <span className="wrx-mobile-badges">
                        <PriorityBadge priority={row.priority} />
                        {row.convertedWoId !== null && (
                          <Link href={`/work-order/${row.convertedWoId}`} className="wrx-linked">
                            WO #{row.convertedWoId}
                          </Link>
                        )}
                      </span>
                      <Link href={`/work-request/${row.id}`} className="secondary-button wrx-row-action">
                        Detail
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {totalPages > 1 && (
          <div className="pagination-bar wrx-pagination">
            <span className="wrx-num">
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
