import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { ASSET_STATUS_META } from "@/lib/assets/status";
import {
  assetFiltersToSearchParams,
  parseAssetListQuery,
  type AssetListFilters,
} from "@/lib/assets/schemas";
import {
  getAssetFilterOptions,
  getAssetStats,
  listAssets,
  type AssetLookupOption,
} from "@/lib/assets/service";
import { lookupMasterData } from "@/lib/master/service";
import {
  AssetFilterBar,
  type LookupOption,
} from "@/app/assets/asset-client";

const numberFormat = new Intl.NumberFormat("id-ID");

const DEFAULT_FILTERS: AssetListFilters = {
  sort: "assetCode",
  order: "asc",
  page: 1,
  pageSize: 20,
};

type AssetsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function toLookupOptions(rows: AssetLookupOption[]): LookupOption[] {
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
  }));
}

export default async function AssetsPage({ searchParams }: AssetsPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "asset.list")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka daftar aset."
      />
    );
  }

  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  const parsed = parseAssetListQuery(params);
  const invalidQuery = !parsed.ok;
  const filters: AssetListFilters = parsed.ok ? parsed.filters : DEFAULT_FILTERS;

  const buildingId = filters.buildingId;
  const floorId = filters.floorId;
  const [optionsResult, listResult, statsResult, floorsResult, roomsResult] =
    await Promise.all([
      getAssetFilterOptions(auth),
      listAssets(auth, filters),
      getAssetStats(auth),
      buildingId
        ? lookupMasterData(auth, "floors", {
            parentId: buildingId,
            includeId: floorId,
          })
        : Promise.resolve({ ok: true as const, data: [] }),
      floorId
        ? lookupMasterData(auth, "rooms", {
            parentId: floorId,
            includeId: filters.roomId,
          })
        : Promise.resolve({ ok: true as const, data: [] }),
    ]);

  const options = optionsResult.ok
    ? optionsResult.data
    : { buildings: [], categories: [], equipmentTypes: [] };
  const rows = listResult.ok ? listResult.data.rows : [];
  const total = listResult.ok ? listResult.data.total : 0;
  const stats = statsResult.ok
    ? statsResult.data
    : { total: 0, active: 0, outOfService: 0, retired: 0, pendingRetire: 0 };
  const currentPage = listResult.ok ? listResult.data.page : 1;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const from = total === 0 ? 0 : (currentPage - 1) * filters.pageSize + 1;
  const to = Math.min(currentPage * filters.pageSize, total);

  const canWrite = hasPermission(auth, "asset.write");
  const canExport = hasPermission(auth, "asset.export");
  const canLabel = hasPermission(auth, "asset.label");

  const hasFilters = Boolean(
    filters.q ||
      filters.buildingId ||
      filters.floorId ||
      filters.roomId ||
      filters.categoryId ||
      filters.typeId ||
      filters.status ||
      filters.pendingRetire,
  );

  function pageHref(target: number) {
    const next = assetFiltersToSearchParams({ ...filters, page: target });
    const query = next.toString();
    return query ? `/assets?${query}` : "/assets";
  }

  function kpiHref(patch: Partial<AssetListFilters>) {
    const next = assetFiltersToSearchParams({
      sort: filters.sort,
      order: filters.order,
      pageSize: filters.pageSize,
      page: 1,
      ...patch,
    });
    const query = next.toString();
    return query ? `/assets?${query}` : "/assets";
  }

  const exportQuery = assetFiltersToSearchParams({
    ...filters,
    page: 1,
  }).toString();
  const exportHref = `/api/assets/export${exportQuery ? `?${exportQuery}` : ""}`;

  return (
    <main id="main-content" className="asset-page">
      <div className="page-heading asset-page-header">
        <div>
          <h1>Asset Management</h1>
          <p>Kelola, pantau, dan telusuri aset engineering yang terdaftar.</p>
        </div>
        <div className="asset-header-actions">
          {canLabel && (
            <Link href="/assets/labels" className="secondary-button">
              Cetak QR
            </Link>
          )}
          {canExport && (
            <a
              href={exportHref}
              className="secondary-button"
              aria-label="Export daftar aset ke CSV"
            >
              Export CSV
            </a>
          )}
          {canWrite && (
            <Link href="/assets/new" className="primary-button">
              Tambah Aset
            </Link>
          )}
        </div>
      </div>

      <div className="kpi-grid asset-kpi-grid" aria-label="Ringkasan aset">
        <Link href={kpiHref({ status: undefined, pendingRetire: undefined })} className="kpi-card kpi-link">
          <span>Total Assets</span>
          <strong>{numberFormat.format(stats.total)}</strong>
          <small>Dalam scope akses</small>
        </Link>
        <Link href={kpiHref({ status: "ACTIVE", pendingRetire: undefined })} className="kpi-card kpi-link">
          <span>Active</span>
          <strong>{numberFormat.format(stats.active)}</strong>
          <small>Sedang beroperasi</small>
        </Link>
        <Link href={kpiHref({ status: "OUT_OF_SERVICE", pendingRetire: undefined })} className="kpi-card kpi-link">
          <span>Out of Service</span>
          <strong>{numberFormat.format(stats.outOfService)}</strong>
          <small>Perlu perhatian</small>
        </Link>
        <Link href={kpiHref({ status: "RETIRED", pendingRetire: undefined })} className="kpi-card kpi-link">
          <span>Retired</span>
          <strong>{numberFormat.format(stats.retired)}</strong>
          <small>Aset historis</small>
        </Link>
      </div>

      <section className="asset-panel" aria-labelledby="asset-list-heading">
        <div className="asset-toolbar">
          <div>
            <h2 id="asset-list-heading">Asset List</h2>
            <p aria-live="polite">
              {listResult.ok
                ? total === 0
                  ? hasFilters
                    ? "Tidak ada aset yang cocok dengan filter."
                    : "Belum ada aset terdaftar."
                  : `Menampilkan ${numberFormat.format(from)}-${numberFormat.format(to)} dari ${numberFormat.format(total)} aset`
                : "Gagal memuat daftar aset."}
            </p>
          </div>
          {stats.pendingRetire > 0 && (
            <Link
              href={kpiHref({ pendingRetire: true, status: undefined })}
              className="pending-retire-link"
            >
              {numberFormat.format(stats.pendingRetire)} usulan pensiun
            </Link>
          )}
        </div>

        {invalidQuery && (
          <div className="alert alert-error" role="alert">
            Sebagian parameter filter tidak valid. Menampilkan filter default.
          </div>
        )}
        {!listResult.ok && (
          <div className="alert alert-error" role="alert">
            Gagal memuat daftar aset ({listResult.code}).
          </div>
        )}

        <AssetFilterBar
          key={assetFiltersToSearchParams(filters).toString()}
          initial={filters}
          buildings={toLookupOptions(options.buildings)}
          categories={toLookupOptions(options.categories)}
          equipmentTypes={toLookupOptions(options.equipmentTypes)}
          initialFloors={
            floorsResult.ok
              ? floorsResult.data.map((row) => ({
                  id: row.id,
                  code: row.code,
                  name: row.name,
                  parentId: row.parentId,
                }))
              : []
          }
          initialRooms={
            roomsResult.ok
              ? roomsResult.data.map((row) => ({
                  id: row.id,
                  code: row.code,
                  name: row.name,
                  parentId: row.parentId,
                }))
              : []
          }
        />

        <div
          className="asset-table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Tabel daftar aset"
        >
          <table className="asset-table">
            <caption className="sr-only">Daftar aset</caption>
            <thead>
              <tr>
                <th scope="col">Kode Aset</th>
                <th scope="col">Nama Aset</th>
                <th scope="col">No. Aset</th>
                <th scope="col">Gedung</th>
                <th scope="col">Lokasi</th>
                <th scope="col">Kategori / Tipe</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((asset) => {
                const status =
                  ASSET_STATUS_META[
                    asset.status as keyof typeof ASSET_STATUS_META
                  ] ?? { label: asset.status, className: "status-retired" };
                const href = `/assets/${encodeURIComponent(asset.assetCode)}`;
                return (
                  <tr key={asset.id}>
                    <td>
                      <Link href={href} className="asset-link asset-code-link">
                        <strong>{asset.assetCode}</strong>
                      </Link>
                    </td>
                    <td>
                      <Link href={href} className="asset-link">
                        <span className="asset-name">{asset.assetName}</span>
                        {asset.retireRequestedAt && asset.status !== "RETIRED" && (
                          <small>Usulan pensiun menunggu</small>
                        )}
                      </Link>
                    </td>
                    <td>{asset.noAsset || "-"}</td>
                    <td>{asset.building.buildingName}</td>
                    <td>
                      <div>{asset.floor.floorName}</div>
                      <small>{asset.room?.roomName || "-"}</small>
                    </td>
                    <td>
                      <div>{asset.category.categoryName}</div>
                      <small>{asset.equipmentType.equipmentTypeName}</small>
                    </td>
                    <td>
                      <span className={`status-badge ${status.className}`}>
                        {status.label}
                      </span>
                    </td>
                    <td>
                      <div className="asset-row-actions">
                        <Link href={href} className="table-action">
                          Lihat
                        </Link>
                        {canWrite && asset.status !== "RETIRED" && (
                          <Link
                            href={`${href}/edit`}
                            className="table-action"
                          >
                            Ubah
                          </Link>
                        )}
                        {canLabel && (
                          <Link
                            href={`/assets/labels?codes=${encodeURIComponent(asset.assetCode)}`}
                            className="table-action"
                          >
                            QR
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {rows.length === 0 && (
                <tr>
                  <td colSpan={8}>
                    <div className="empty-state">
                      <strong>
                        {hasFilters
                          ? "Tidak ada aset yang cocok"
                          : "Belum ada aset terdaftar"}
                      </strong>
                      <p>
                        {hasFilters
                          ? "Coba ubah kata kunci atau reset filter untuk melihat semua aset dalam scope Anda."
                          : "Data aset akan tampil di sini setelah aset diimpor."}
                      </p>
                      {hasFilters && (
                        <Link href="/assets" className="secondary-button">
                          Reset filter
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <nav className="pagination" aria-label="Paginasi daftar aset">
            {currentPage > 1 ? (
              <Link href={pageHref(currentPage - 1)} rel="prev">
                Sebelumnya
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                Sebelumnya
              </span>
            )}
            <span>
              Halaman {currentPage} dari {totalPages}
            </span>
            {currentPage < totalPages ? (
              <Link href={pageHref(currentPage + 1)} rel="next">
                Berikutnya
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                Berikutnya
              </span>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
