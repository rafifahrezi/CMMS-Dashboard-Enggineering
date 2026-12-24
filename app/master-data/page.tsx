import Link from "next/link";
import { notFound } from "next/navigation";
import {
  MasterCreateForm,
  MasterRowActions,
  type ParentOption,
} from "@/app/master-data/master-actions";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import { requirePageAuth } from "@/lib/auth/page-guard";
import {
  ENTITY_CONFIGS,
  isMasterEntitySlug,
  type MasterDto,
  type MasterEntitySlug,
} from "@/lib/master/registry";
import {
  masterFiltersToSearchParams,
  parseMasterListQuery,
  type MasterListQuery,
} from "@/lib/master/schemas";
import { listMasterData, lookupMasterData } from "@/lib/master/service";

const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

const numberFormat = new Intl.NumberFormat("id-ID");

const TABS: { slug: MasterEntitySlug; label: string }[] = [
  { slug: "buildings", label: "Gedung" },
  { slug: "floors", label: "Lantai" },
  { slug: "rooms", label: "Ruang" },
  { slug: "asset-categories", label: "Kategori Aset" },
  { slug: "equipment-types", label: "Tipe Peralatan" },
  { slug: "divisions", label: "Divisi" },
];

const DEFAULT_FILTERS: MasterListQuery = {
  status: "active",
  page: 1,
  pageSize: 20,
};

type MasterDataPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function toLookupOptions(
  rows: { id: number; code: string | null; name: string; parentId: number | null }[],
): ParentOption[] {
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
  }));
}

function buildQuery(
  entity: MasterEntitySlug,
  filters: MasterListQuery,
  overrides: Record<string, string | undefined> = {},
): string {
  const next = masterFiltersToSearchParams(filters);
  next.set("entity", entity);
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) next.delete(key);
    else next.set(key, value);
  }
  return next.toString();
}

function SortLink({
  entity,
  field,
  label,
  filters,
}: {
  entity: MasterEntitySlug;
  field: string;
  label: string;
  filters: MasterListQuery;
}) {
  const active = filters.sort === field;
  const currentOrder = filters.order === "desc" ? "desc" : "asc";
  const nextOrder = active && currentOrder === "asc" ? "desc" : "asc";
  const query = buildQuery(entity, filters, {
    sort: field,
    order: nextOrder,
    page: undefined,
  });
  const ariaSort = active
    ? currentOrder === "asc"
      ? "ascending"
      : "descending"
    : "none";
  return (
    <th scope="col" aria-sort={ariaSort}>
      <Link href={`/master-data?${query}`} className="table-action">
        {label}
        {active ? (currentOrder === "asc" ? " ↑" : " ↓") : ""}
      </Link>
    </th>
  );
}

function parentLabel(row: MasterDto): string {
  if (!row.parentName) return "—";
  return row.parentCode ? `${row.parentCode} — ${row.parentName}` : row.parentName;
}

export default async function MasterDataPage({ searchParams }: MasterDataPageProps) {
  const auth = await requirePageAuth();
  const raw = await searchParams;
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) urlParams.set(key, first);
  }

  const entityRaw = urlParams.get("entity") ?? "buildings";
  if (!isMasterEntitySlug(entityRaw)) notFound();
  const entity = entityRaw;
  const config = ENTITY_CONFIGS[entity];

  const parsed = parseMasterListQuery(urlParams);
  const filters = parsed.ok ? parsed.filters : DEFAULT_FILTERS;

  const list = await listMasterData(auth, entity, filters);

  const [buildingLookup, floorLookup, familyRows] = await Promise.all([
    entity === "floors" || entity === "rooms"
      ? lookupMasterData(auth, "buildings")
      : Promise.resolve({ ok: true as const, data: [] }),
    entity === "rooms"
      ? lookupMasterData(auth, "floors")
      : Promise.resolve({ ok: true as const, data: [] }),
    entity === "equipment-types"
      ? prisma.equipmentType.groupBy({
          by: ["equipmentFamily"],
          where: { equipmentFamily: { not: null } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const buildingOptions = toLookupOptions(
    buildingLookup.ok ? buildingLookup.data : [],
  );
  const floorOptions = toLookupOptions(
    floorLookup.ok ? floorLookup.data : [],
  );
  const floorOptionsByBuilding = floorOptions.map((option) => {
    const building = buildingOptions.find((item) => item.id === option.parentId);
    return {
      ...option,
      name: building ? `${building.name} / ${option.name}` : option.name,
    };
  });

  const familyOptions = familyRows
    .map((row) => row.equipmentFamily)
    .filter((value): value is string => Boolean(value));

  const rows = list.ok ? list.data.rows : [];
  const total = list.ok ? list.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, totalPages);
  const from = total === 0 ? 0 : (page - 1) * filters.pageSize + 1;
  const to = Math.min(page * filters.pageSize, total);

  const canCreate = hasPermission(auth, "master_data.create");
  const canUpdate = hasPermission(auth, "master_data.update");
  const canDeactivate = hasPermission(auth, "master_data.deactivate");

  function pageHref(target: number) {
    const query = buildQuery(entity, filters, { page: String(target) });
    return `/master-data?${query}`;
  }

  const hasFilters = Boolean(
    filters.q ||
      filters.status !== "active" ||
      filters.buildingId ||
      filters.floorId,
  );

  return (
    <main id="main-content" className="asset-page">
      <div className="page-heading">
        <div>
          <h1>Master Data</h1>
          <p>
            Sumber data referensi terpusat untuk lokasi dan klasifikasi aset
            Engineer.PU CMMS.
          </p>
        </div>
      </div>

      <nav className="master-tabs" aria-label="Kategori master data">
        {TABS.map((tab) => {
          const active = tab.slug === entity;
          return (
            <Link
              key={tab.slug}
              href={`/master-data?entity=${tab.slug}`}
              className={`master-tab ${active ? "master-tab-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {!parsed.ok && (
        <div className="alert alert-error" role="alert">
          Sebagian parameter filter tidak valid dan diabaikan.
        </div>
      )}

      {entity === "floors" && filters.buildingId && (
        <div className="master-explorer-bar">
          <span>
            Gedung:{" "}
            <strong>
              {buildingOptions.find((item) => item.id === filters.buildingId)?.name ??
                `#${filters.buildingId}`}
            </strong>
          </span>
          <Link
            href={buildQuery("floors", { ...filters, buildingId: undefined }, { page: undefined })}
            className="secondary-button"
          >
            Lihat semua gedung
          </Link>
        </div>
      )}
      {entity === "rooms" && filters.floorId && (
        <div className="master-explorer-bar">
          <span>
            Lantai:{" "}
            <strong>
              {floorOptionsByBuilding.find((item) => item.id === filters.floorId)
                ?.name ?? `#${filters.floorId}`}
            </strong>
          </span>
          <Link
            href={buildQuery("rooms", { ...filters, floorId: undefined }, { page: undefined })}
            className="secondary-button"
          >
            Lihat semua lantai
          </Link>
        </div>
      )}

      {canCreate && (
        <MasterCreateForm
          entity={entity}
          label={config.label}
          parentOptions={
            entity === "floors"
              ? buildingOptions
              : entity === "rooms"
                ? floorOptionsByBuilding
                : undefined
          }
          familyOptions={familyOptions}
        />
      )}

      <section className="asset-panel" aria-labelledby="master-list-heading">
        <div className="asset-toolbar">
          <div>
            <h2 id="master-list-heading">Daftar {config.label}</h2>
            <p aria-live="polite">
              {list.ok
                ? total === 0
                  ? hasFilters
                    ? "Tidak ada data yang cocok dengan filter."
                    : `Belum ada data ${config.label}.`
                  : `Menampilkan ${numberFormat.format(from)}–${numberFormat.format(to)} dari ${numberFormat.format(total)} data`
                : "Gagal memuat data."}
            </p>
          </div>
        </div>

        <form
          className="asset-filters"
          action="/master-data"
          method="get"
          role="search"
          aria-label={`Filter ${config.label}`}
        >
          <input type="hidden" name="entity" value={entity} />
          {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
          {filters.order && <input type="hidden" name="order" value={filters.order} />}
          <div className="filter-field filter-search">
            <label htmlFor="master-q">Cari {config.label.toLowerCase()}</label>
            <input
              id="master-q"
              className="asset-search"
              name="q"
              type="search"
              defaultValue={filters.q ?? ""}
              placeholder="Kode atau nama"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="filter-field">
            <label htmlFor="master-status">Status</label>
            <select
              id="master-status"
              name="status"
              defaultValue={filters.status}
            >
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
              <option value="all">Semua status</option>
            </select>
          </div>
          {entity === "floors" && (
            <div className="filter-field">
              <label htmlFor="master-building">Gedung</label>
              <select
                id="master-building"
                name="buildingId"
                defaultValue={filters.buildingId ? String(filters.buildingId) : ""}
              >
                <option value="">Semua gedung</option>
                {buildingOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.code ? `${option.code} — ` : ""}
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {entity === "rooms" && (
            <div className="filter-field">
              <label htmlFor="master-floor">Lantai</label>
              <select
                id="master-floor"
                name="floorId"
                defaultValue={filters.floorId ? String(filters.floorId) : ""}
              >
                <option value="">Semua lantai</option>
                {floorOptionsByBuilding.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.code ? `${option.code} — ` : ""}
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="filter-field">
            <label htmlFor="master-sort">Urutkan</label>
            <select
              id="master-sort"
              name="sort"
              defaultValue={filters.sort ?? config.sortOptions[0]?.value ?? "code"}
            >
              {config.sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="master-order">Arah</label>
            <select id="master-order" name="order" defaultValue={filters.order ?? "asc"}>
              <option value="asc">Naik</option>
              <option value="desc">Turun</option>
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="master-page-size">Per halaman</label>
            <select
              id="master-page-size"
              name="pageSize"
              defaultValue={String(filters.pageSize)}
            >
              {[20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-actions">
            <button type="submit" className="primary-button">
              Terapkan
            </button>
            <Link href={`/master-data?entity=${entity}`} className="secondary-button">
              Reset
            </Link>
          </div>
        </form>

        {!list.ok && (
          <div className="alert alert-error" role="alert">
            Gagal memuat {config.label.toLowerCase()} ({list.code}).
          </div>
        )}

        <div
          className="asset-table-wrapper"
          tabIndex={0}
          role="region"
          aria-label={`Tabel ${config.label}`}
        >
          <table className="asset-table">
            <caption className="sr-only">Daftar {config.label}</caption>
            <thead>
              <tr>
                <SortLink
                  entity={entity}
                  field="code"
                  label={config.codeLabel}
                  filters={filters}
                />
                <SortLink
                  entity={entity}
                  field="name"
                  label={config.nameLabel}
                  filters={filters}
                />
                {(entity === "floors" || entity === "rooms") && (
                  <th scope="col">Induk</th>
                )}
                {entity === "floors" && (
                  <SortLink
                    entity={entity}
                    field="floorOrder"
                    label="Urutan"
                    filters={filters}
                  />
                )}
                {entity === "rooms" && <th scope="col">Tipe</th>}
                {entity === "equipment-types" && (
                  <SortLink
                    entity={entity}
                    field="family"
                    label="Family"
                    filters={filters}
                  />
                )}
                <th scope="col">Status</th>
                <th scope="col">Diperbarui</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.code ?? "—"}</strong>
                  </td>
                  <td>
                    <span className="asset-name">{row.name}</span>
                    {row.description && <small>{row.description}</small>}
                  </td>
                  {(entity === "floors" || entity === "rooms") && (
                    <td>{parentLabel(row)}</td>
                  )}
                  {entity === "floors" && <td>{row.floorOrder ?? 0}</td>}
                  {entity === "rooms" && <td>{row.roomType ?? "—"}</td>}
                  {entity === "equipment-types" && (
                    <td>{row.equipmentFamily ?? "—"}</td>
                  )}
                  <td>
                    <span
                      className={`status-badge ${
                        row.effectiveActive ? "status-active" : "status-retired"
                      }`}
                    >
                      {row.isActive
                        ? row.effectiveActive
                          ? "Aktif"
                          : "Nonaktif (induk)"
                        : "Nonaktif"}
                    </span>
                  </td>
                  <td>{dateTimeFormat.format(new Date(row.updatedAt))}</td>
                  <td>
                    <div className="master-row-cell-actions">
                      {entity === "buildings" && (
                        <Link
                          href={buildQuery("floors", { ...DEFAULT_FILTERS, buildingId: row.id })}
                          className="table-action"
                        >
                          Lihat lantai
                        </Link>
                      )}
                      {entity === "floors" && (
                        <Link
                          href={buildQuery("rooms", { ...DEFAULT_FILTERS, floorId: row.id })}
                          className="table-action"
                        >
                          Lihat ruang
                        </Link>
                      )}
                      <MasterRowActions
                        entity={entity}
                        row={row}
                        label={config.label}
                        canUpdate={canUpdate}
                        canDeactivate={canDeactivate}
                        familyOptions={familyOptions}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9}>
                    <div className="empty-state">
                      <strong>
                        {hasFilters
                          ? "Tidak ada data yang cocok"
                          : `Belum ada data ${config.label}`}
                      </strong>
                      <p>
                        {hasFilters
                          ? "Coba ubah kata kunci atau reset filter untuk melihat semua data dalam scope Anda."
                          : canCreate
                            ? `Tambahkan ${config.label.toLowerCase()} untuk mulai mengisi master data.`
                            : "Hubungi Admin untuk menambahkan data referensi."}
                      </p>
                      {hasFilters && (
                        <Link
                          href={`/master-data?entity=${entity}`}
                          className="secondary-button"
                        >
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
          <nav className="pagination" aria-label={`Paginasi ${config.label}`}>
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
