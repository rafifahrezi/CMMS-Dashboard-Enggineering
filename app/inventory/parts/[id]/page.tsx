import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { INVENTORY_ITEM_TYPE_LABELS, parseInventoryId } from "@/lib/inventory/rules";
import { getPart } from "@/lib/inventory/service";
import {
  getInventoryBuildings,
  getInventoryEquipmentTypes,
} from "@/lib/inventory/page-data";
import {
  formatQty,
  formatRupiah,
  formatWibDateTime,
  movementTypeClass,
  stockStatusClass,
} from "../../formatters";
import { STOCK_STATUS_LABELS } from "@/lib/inventory/rules";
import { DeactivatePartButton, PartForm } from "../../inventory-client";

export const dynamic = "force-dynamic";

export default async function InventoryPartDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat detail part."
      />
    );
  }
  const { id: raw } = await params;
  const id = parseInventoryId(raw);
  if (id === null) notFound();
  const result = await getPart(auth, id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") notFound();
    return (
      <AccessDenied
        title="Tidak dapat melihat part"
        message={result.message ?? "Part berada di luar scope akses Anda."}
      />
    );
  }
  const part = result.data as typeof result.data & {
    recentMovements: {
      id: number;
      type: string;
      qty: number;
      occurredAt: string;
      refType: string | null;
      refId: string | null;
      referenceNumber: string;
      building: { id: number; code: string; name: string };
      createdBy: { id: number; name: string };
    }[];
    purchaseRequests: {
      id: number;
      qty: number;
      request: {
        id: number;
        status: string;
        createdAt: string;
        building: { id: number; code: string; name: string };
      };
    }[];
  };
  const canManage = hasPermission(auth, "inv:part-manage");
  const [buildings, equipmentTypes] = canManage
    ? await Promise.all([getInventoryBuildings(auth), getInventoryEquipmentTypes()])
    : [[], []];

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <Link href="/inventory/parts">Parts</Link> /{" "}
        <span aria-current="page">{part.code}</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>{part.code} · {part.name}</h1>
          <p>
            {INVENTORY_ITEM_TYPE_LABELS[part.itemType]} · {part.category ?? "Tanpa kategori"} ·{" "}
            {part.unit}
            {!part.isActive ? " · NONAKTIF" : ""}
          </p>
          <div className="wo-header-badges">
            <span className={stockStatusClass(part.stockStatus)}>
              {STOCK_STATUS_LABELS[part.stockStatus]}
            </span>
          </div>
        </div>
        <div className="asset-header-actions pm-header-actions">
          <Link href="/inventory/parts" className="secondary-button">Kembali</Link>
          {canManage && part.isActive && <DeactivatePartButton partId={part.id} />}
        </div>
      </div>

      <div className="wr-detail-grid">
        <div className="wr-main-column">
          <section className="asset-panel wo-panel">
            <h2>Informasi Part</h2>
            <dl className="detail-list">
              <div className="detail-row"><dt>Kode</dt><dd>{part.code}</dd></div>
              <div className="detail-row"><dt>Nama</dt><dd>{part.name}</dd></div>
              <div className="detail-row"><dt>Deskripsi</dt><dd>{part.description ?? "Belum diisi"}</dd></div>
              <div className="detail-row"><dt>Merk / Part Number</dt><dd>{part.brand ?? "—"} / {part.partNumber ?? "—"}</dd></div>
              <div className="detail-row"><dt>Barcode</dt><dd>{part.barcode ?? "—"}</dd></div>
              <div className="detail-row"><dt>Gedung Default</dt><dd>{part.defaultBuilding ? `${part.defaultBuilding.code} — ${part.defaultBuilding.name}` : "—"}</dd></div>
              <div className="detail-row"><dt>Lokasi Penyimpanan</dt><dd>{part.storageLocation ?? "—"}</dd></div>
              <div className="detail-row"><dt>Min / Max / Reorder</dt><dd>{part.minStock} / {part.maxStock ?? "—"} / {part.reorderPoint ?? "—"}</dd></div>
              <div className="detail-row"><dt>Unit Cost</dt><dd>{formatRupiah(part.unitCost)}</dd></div>
              <div className="detail-row">
                <dt>Kompatibilitas Equipment</dt>
                <dd>
                  {part.equipmentTypes.length === 0
                    ? "—"
                    : part.equipmentTypes.map((type) => `${type.code} — ${type.name}`).join("; ")}
                </dd>
              </div>
              <div className="detail-row"><dt>Dibuat / Diperbarui</dt><dd>{formatWibDateTime(part.createdAt)} / {formatWibDateTime(part.updatedAt)}</dd></div>
            </dl>

            <h3>Saldo per Gedung (scope)</h3>
            {part.balances.length === 0 ? (
              <p className="wo-muted">Belum ada saldo stok dalam scope Anda.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr><th>Gedung</th><th>On Hand</th><th>Reserved</th><th>Available</th></tr>
                  </thead>
                  <tbody>
                    {part.balances.map((balance) => (
                      <tr key={balance.buildingId}>
                        <td>Gedung #{balance.buildingId}</td>
                        <td>{formatQty(balance.qty)} {part.unit}</td>
                        <td>{formatQty(balance.reservedQty)}</td>
                        <td>{formatQty(balance.availableQty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="asset-panel wo-panel">
            <h2>Mutasi Terbaru</h2>
            {part.recentMovements.length === 0 ? (
              <p className="wo-muted">Belum ada mutasi stok untuk part ini dalam scope Anda.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table inv-table">
                  <thead>
                    <tr><th>Waktu (WIB)</th><th>Tipe</th><th>Qty</th><th>Gedung</th><th>Referensi</th><th>Oleh</th></tr>
                  </thead>
                  <tbody>
                    {part.recentMovements.map((movement) => (
                      <tr key={movement.id}>
                        <td>{formatWibDateTime(movement.occurredAt)}</td>
                        <td><span className={movementTypeClass(movement.type)}>{movement.type}</span></td>
                        <td>{movement.qty > 0 ? "+" : ""}{formatQty(movement.qty)}</td>
                        <td>{movement.building.name}</td>
                        <td>
                          {movement.refType ?? movement.type}
                          {movement.refId ? ` #${movement.refId}` : ""}
                          {movement.referenceNumber ? ` · ${movement.referenceNumber}` : ""}
                        </td>
                        <td>{movement.createdBy.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {hasPermission(auth, "inv:pr-read") && (
              <>
            <h3>Riwayat Purchase Request</h3>
            {part.purchaseRequests.length === 0 ? (
              <p className="wo-muted">Belum ada purchase request untuk part ini.</p>
            ) : (
              <ul className="pm-compact-list">
                {part.purchaseRequests.map((item) => (
                  <li key={item.id}>
                    <Link href="/inventory/purchase-requests" className="asset-link">
                      PR #{item.request.id} · {item.request.status} · qty {item.qty}
                    </Link>{" "}
                    · {item.request.building.name} · {formatWibDateTime(item.request.createdAt)}
                  </li>
                ))}
              </ul>
            )}
              </>
            )}
          </section>

          {canManage && (
            <section className="asset-panel wo-panel">
              <h2>Ubah Part</h2>
              <PartForm
                part={{
                  id: part.id,
                  code: part.code,
                  name: part.name,
                  description: part.description,
                  category: part.category,
                  itemType: part.itemType,
                  unit: part.unit,
                  brand: part.brand,
                  partNumber: part.partNumber,
                  minStock: part.minStock,
                  maxStock: part.maxStock,
                  reorderPoint: part.reorderPoint,
                  defaultBuildingId: part.defaultBuildingId,
                  storageLocation: part.storageLocation,
                  unitCost: part.unitCost,
                  barcode: part.barcode,
                  isActive: part.isActive,
                  updatedAt: part.updatedAt,
                  equipmentTypes: part.equipmentTypes,
                }}
                buildings={buildings}
                equipmentTypes={equipmentTypes}
              />
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
