import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  INVENTORY_ITEM_TYPES,
  INVENTORY_ITEM_TYPE_LABELS,
  STOCK_STATUS_LABELS,
  STOCK_STATUSES,
} from "@/lib/inventory/rules";
import { parsePartListQuery } from "@/lib/inventory/schemas";
import { listParts } from "@/lib/inventory/service";
import {
  getInventoryBuildings,
  getInventoryEquipmentTypes,
} from "@/lib/inventory/page-data";
import InventoryTabs from "../inventory-tabs";
import { pageHref, searchParamsToUrlSearchParams } from "../query";
import {
  formatQty,
  formatWibDateTime,
  stockStatusClass,
} from "../formatters";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function InventoryPartsPage({ searchParams }: Props) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka katalog inventory."
      />
    );
  }

  const params = searchParamsToUrlSearchParams(await searchParams);
  const parsed = parsePartListQuery(params);
  if (!parsed.ok) {
    return (
      <main id="main-content" className="asset-page pm-page inv-page">
        <div className="alert alert-error" role="alert">{parsed.message}</div>
      </main>
    );
  }
  const filters = parsed.filters;
  const [result, buildings, equipmentTypes] = await Promise.all([
    listParts(auth, filters),
    getInventoryBuildings(auth),
    getInventoryEquipmentTypes(),
  ]);
  const canManage = hasPermission(auth, "inv:part-manage");
  const rows = result.ok ? result.data.rows : [];
  const total = result.ok ? result.data.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const path = "/inventory/parts";

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <span aria-current="page">Parts</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Inventory Parts</h1>
          <p>Katalog material, spare part, dan consumable beserta kompatibilitas equipment type.</p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          {canManage && (
            <Link href="/inventory/parts/new" className="primary-button">
              + Part Baru
            </Link>
          )}
        </div>
      </div>

      <InventoryTabs />

      <form className="wr-filter-bar" action={path} method="get">
        <div className="form-field">
          <label htmlFor="inv-q">Cari</label>
          <input id="inv-q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Kode, nama, merk, part number" />
        </div>
        <div className="form-field">
          <label htmlFor="inv-type">Tipe</label>
          <select id="inv-type" name="itemType" defaultValue={filters.itemType ?? ""}>
            <option value="">Semua</option>
            {INVENTORY_ITEM_TYPES.map((type) => (
              <option key={type} value={type}>
                {INVENTORY_ITEM_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-building">Gedung</label>
          <select id="inv-building" name="buildingId" defaultValue={filters.buildingId ?? ""}>
            <option value="">Semua</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-equipment">Equipment Type</label>
          <select id="inv-equipment" name="equipmentTypeId" defaultValue={filters.equipmentTypeId ?? ""}>
            <option value="">Semua</option>
            {equipmentTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.code} — {type.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-status">Status Stok</label>
          <select id="inv-status" name="stockStatus" defaultValue={filters.stockStatus ?? ""}>
            <option value="">Semua</option>
            {STOCK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STOCK_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-active">Aktif</label>
          <select id="inv-active" name="active" defaultValue={filters.active === undefined ? "" : String(filters.active)}>
            <option value="">Semua</option>
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-sort">Urutkan</label>
          <select id="inv-sort" name="sort" defaultValue={filters.sort}>
            <option value="code">Kode</option>
            <option value="name">Nama</option>
            <option value="category">Kategori</option>
            <option value="updatedAt">Terakhir Diubah</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-order">Arah</label>
          <select id="inv-order" name="order" defaultValue={filters.order}>
            <option value="asc">Naik</option>
            <option value="desc">Turun</option>
          </select>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button">Terapkan</button>
          <Link href={path} className="secondary-button">Reset</Link>
        </div>
      </form>

      <section className="asset-panel wr-panel" aria-labelledby="inv-parts-heading">
        <div className="asset-toolbar">
          <h2 id="inv-parts-heading">Daftar Part ({total})</h2>
        </div>
        {!result.ok ? (
          <div className="alert alert-error" role="alert">
            {result.code === "FORBIDDEN" ? "Anda tidak memiliki izin melihat part." : result.message ?? "Gagal memuat part."}
          </div>
        ) : rows.length === 0 ? (
          <div className="wr-empty">
            <strong>Tidak ada part ditemukan</strong>
            <p>Ubah filter atau buat part baru bila Anda memiliki izin.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap wr-table-wrap" role="region" aria-label="Daftar part" tabIndex={0}>
              <table className="data-table inv-table">
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Nama</th>
                    <th>Tipe / Kategori</th>
                    <th>Stok (scope)</th>
                    <th>Min</th>
                    <th>Status</th>
                    <th>Kompatibilitas</th>
                    <th>Diperbarui</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/inventory/parts/${row.id}`} className="wr-number">
                          {row.code}
                        </Link>
                        {!row.isActive && <small>Nonaktif</small>}
                      </td>
                      <td>
                        <strong>{row.name}</strong>
                        <small>{row.brand ? `${row.brand} · ` : ""}{row.partNumber ?? "—"}</small>
                      </td>
                      <td>
                        {INVENTORY_ITEM_TYPE_LABELS[row.itemType]}
                        <small>{row.category ?? "Tanpa kategori"}</small>
                      </td>
                      <td>
                        {formatQty(row.totalStock)} {row.unit}
                        <small>Available {formatQty(row.availableStock)}</small>
                      </td>
                      <td>{formatQty(row.minStock)}</td>
                      <td>
                        <span className={stockStatusClass(row.stockStatus)}>
                          {STOCK_STATUS_LABELS[row.stockStatus]}
                        </span>
                      </td>
                      <td>
                        {row.equipmentTypes.length === 0
                          ? "—"
                          : row.equipmentTypes.map((type) => type.code).join(", ")}
                      </td>
                      <td>{formatWibDateTime(row.updatedAt)}</td>
                      <td>
                        <Link href={`/inventory/parts/${row.id}`} className="table-action">
                          Detail
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pagination" aria-label="Paginasi part">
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
