import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { canAccessBuilding, hasPermission } from "@/lib/authorization/access-control";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { ASSET_STATUS_META } from "@/lib/assets/status";
import {
  assetFilterWhere,
  assetFiltersToSearchParams,
  parseAssetFilters,
} from "@/lib/assets/where";

const PAGE_SIZE = 20;
const numberFormat = new Intl.NumberFormat("id-ID");

const assetSelect = {
  id: true,
  assetCode: true,
  assetName: true,
  noAsset: true,
  status: true,
  building: { select: { buildingName: true } },
  floor: { select: { floorName: true } },
  room: { select: { roomName: true } },
  category: { select: { categoryName: true } },
  equipmentType: { select: { equipmentTypeName: true } },
} as const;

type AssetsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AssetsPage({ searchParams }: AssetsPageProps) {
  const auth = await requirePageAuth();
  const raw = await searchParams;
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) urlParams.set(key, first);
  }

  const parsedFilters = parseAssetFilters(urlParams);
  const buildingId =
    parsedFilters.buildingId !== undefined &&
    canAccessBuilding(auth, parsedFilters.buildingId)
      ? parsedFilters.buildingId
      : undefined;
  const filters = {
    ...parsedFilters,
    buildingId,
    floorId: buildingId ? parsedFilters.floorId : undefined,
    roomId: buildingId && parsedFilters.floorId ? parsedFilters.roomId : undefined,
  };
  const where = assetFilterWhere(auth, filters);
  const scopeWhere = assetFilterWhere(auth, {});

  const requestedPage = Number.parseInt(urlParams.get("page") ?? "1", 10);
  const safeRequestedPage =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const [
    total,
    totalAssets,
    activeCount,
    outOfServiceCount,
    retiredCount,
    buildings,
    categories,
    equipmentTypes,
  ] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.count({ where: scopeWhere }),
    prisma.asset.count({ where: { ...scopeWhere, status: "ACTIVE" } }),
    prisma.asset.count({ where: { ...scopeWhere, status: "OUT_OF_SERVICE" } }),
    prisma.asset.count({ where: { ...scopeWhere, status: "RETIRED" } }),
    prisma.building.findMany({
      where: {
        status: true,
        ...(auth.globalBuildingScope
          ? {}
          : { id: { in: auth.buildingIds } }),
      },
      orderBy: { buildingName: "asc" },
      select: { id: true, buildingName: true },
    }),
    prisma.assetCategory.findMany({
      where: { isActive: true },
      orderBy: { categoryName: "asc" },
      select: { id: true, categoryName: true },
    }),
    prisma.equipmentType.findMany({
      where: {
        isActive: true,
        ...(auth.familyRestrictions.length > 0
          ? { equipmentFamily: { in: auth.familyRestrictions } }
          : {}),
      },
      orderBy: { equipmentTypeName: "asc" },
      select: { id: true, equipmentTypeName: true },
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(safeRequestedPage, totalPages);
  const assets = await prisma.asset.findMany({
    where,
    select: assetSelect,
    orderBy: { assetCode: "asc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  const hasFilters = Boolean(
    filters.q ||
      filters.buildingId ||
      filters.categoryId ||
      filters.equipmentTypeId ||
      filters.status,
  );
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  function pageHref(target: number) {
    const next = assetFiltersToSearchParams(filters);
    if (target > 1) next.set("page", String(target));
    const query = next.toString();
    return query ? `/assets?${query}` : "/assets";
  }

  const exportQuery = assetFiltersToSearchParams(filters).toString();
  const exportHref = `/api/assets/export${exportQuery ? `?${exportQuery}` : ""}`;

  return (
    <main id="main-content" className="asset-page">
      <div className="page-heading">
        <div>
          <h1>Asset Management</h1>
          <p>Kelola, pantau, dan telusuri aset engineering yang terdaftar.</p>
        </div>

        {hasPermission(auth, "asset.export") && (
          <a
            href={exportHref}
            className="secondary-button"
            aria-label="Export daftar aset ke CSV"
          >
            Export CSV
          </a>
        )}
      </div>

      <div className="kpi-grid" aria-label="Ringkasan aset">
        <div className="kpi-card">
          <span>Total Assets</span>
          <strong>{numberFormat.format(totalAssets)}</strong>
          <small>Dalam scope akses</small>
        </div>

        <div className="kpi-card">
          <span>Active</span>
          <strong>{numberFormat.format(activeCount)}</strong>
          <small>Sedang beroperasi</small>
        </div>

        <div className="kpi-card">
          <span>Out of Service</span>
          <strong>{numberFormat.format(outOfServiceCount)}</strong>
          <small>Perlu perhatian</small>
        </div>

        <div className="kpi-card">
          <span>Retired</span>
          <strong>{numberFormat.format(retiredCount)}</strong>
          <small>Aset historis</small>
        </div>
      </div>

      <section className="asset-panel" aria-labelledby="asset-list-heading">
        <div className="asset-toolbar">
          <div>
            <h2 id="asset-list-heading">Asset List</h2>
            <p aria-live="polite">
              {total === 0
                ? hasFilters
                  ? "Tidak ada aset yang cocok dengan filter."
                  : "Belum ada aset terdaftar."
                : `Menampilkan ${numberFormat.format(from)}–${numberFormat.format(to)} dari ${numberFormat.format(total)} aset`}
            </p>
          </div>
        </div>

        <form
          className="asset-filters"
          action="/assets"
          method="get"
          role="search"
          aria-label="Filter aset"
        >
          <div className="filter-field filter-search">
            <label htmlFor="asset-q">Cari aset</label>
            <input
              id="asset-q"
              className="asset-search"
              name="q"
              type="search"
              defaultValue={filters.q ?? ""}
              placeholder="Kode, nama, atau no. aset"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="filter-field">
            <label htmlFor="asset-building">Gedung</label>
            <select
              id="asset-building"
              name="buildingId"
              defaultValue={filters.buildingId ? String(filters.buildingId) : ""}
            >
              <option value="">Semua gedung</option>
              {buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.buildingName}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="asset-category">Kategori</label>
            <select
              id="asset-category"
              name="categoryId"
              defaultValue={
                filters.categoryId ? String(filters.categoryId) : ""
              }
            >
              <option value="">Semua kategori</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.categoryName}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="asset-type">Tipe equipment</label>
            <select
              id="asset-type"
              name="equipmentTypeId"
              defaultValue={
                filters.equipmentTypeId
                  ? String(filters.equipmentTypeId)
                  : ""
              }
            >
              <option value="">Semua tipe</option>
              {equipmentTypes.map((equipmentType) => (
                <option key={equipmentType.id} value={equipmentType.id}>
                  {equipmentType.equipmentTypeName}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="asset-status">Status</label>
            <select
              id="asset-status"
              name="status"
              defaultValue={filters.status ?? ""}
            >
              <option value="">Semua status</option>
              {Object.entries(ASSET_STATUS_META).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-actions">
            <button type="submit" className="primary-button">
              Terapkan
            </button>
            <Link href="/assets" className="secondary-button">
              Reset
            </Link>
          </div>
        </form>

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
                <th scope="col">ID Asset</th>
                <th scope="col">Asset</th>
                <th scope="col">No Asset</th>
                <th scope="col">Building</th>
                <th scope="col">Location</th>
                <th scope="col">Equipment Type</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>

            <tbody>
              {assets.map((asset) => {
                const status =
                  ASSET_STATUS_META[asset.status as keyof typeof ASSET_STATUS_META] ??
                  { label: asset.status, className: "status-retired" };
                return (
                  <tr key={asset.id}>
                    <td>
                      <Link
                        href={`/assets/${asset.id}`}
                        className="asset-link"
                      >
                        <strong>{asset.assetCode}</strong>
                      </Link>
                    </td>

                    <td>
                      <Link
                        href={`/assets/${asset.id}`}
                        className="asset-link"
                      >
                        <span className="asset-name">{asset.assetName}</span>
                        <small>{asset.category.categoryName}</small>
                      </Link>
                    </td>

                    <td>{asset.noAsset || "—"}</td>
                    <td>{asset.building.buildingName}</td>
                    <td>
                      <div>{asset.floor.floorName}</div>
                      <small>{asset.room?.roomName || "—"}</small>
                    </td>
                    <td>{asset.equipmentType.equipmentTypeName}</td>
                    <td>
                      <span className={`status-badge ${status.className}`}>
                        {status.label}
                      </span>
                    </td>
                    <td>
                      <Link
                        href={`/assets/${asset.id}`}
                        className="table-action"
                        aria-label={`Lihat detail ${asset.assetName}`}
                      >
                        Lihat
                      </Link>
                    </td>
                  </tr>
                );
              })}

              {assets.length === 0 && (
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
                          ? "Coba ubah kata kunci atau reset filter untuk melihat semua aset."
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
            {page > 1 ? (
              <Link href={pageHref(page - 1)} rel="prev">
                ← Sebelumnya
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                ← Sebelumnya
              </span>
            )}

            <span>
              Halaman {page} dari {totalPages}
            </span>

            {page < totalPages ? (
              <Link href={pageHref(page + 1)} rel="next">
                Berikutnya →
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                Berikutnya →
              </span>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
