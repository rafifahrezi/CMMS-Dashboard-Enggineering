import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PURCHASE_REQUEST_STATUS_LABELS,
  parseInventoryId,
} from "@/lib/inventory/rules";
import { getPurchaseRequest } from "@/lib/inventory/service";
import {
  formatRupiah,
  formatWibDate,
  formatWibDateTime,
  statusClass,
} from "../../formatters";
import { DecisionButtons } from "../../inventory-client";

export const dynamic = "force-dynamic";

export default async function PurchaseRequestDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:pr-read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat purchase request."
      />
    );
  }
  const { id: raw } = await params;
  const id = parseInventoryId(raw);
  if (id === null) notFound();
  const result = await getPurchaseRequest(auth, id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") notFound();
    return (
      <AccessDenied
        title="Tidak dapat melihat purchase request"
        message={result.message ?? "Data berada di luar scope akses Anda."}
      />
    );
  }
  const pr = result.data;
  const canApprove = hasPermission(auth, "inv:pr-approve");
  const bmThresholdRaw = process.env.INV_PR_BM_ABOVE?.trim() ?? "";
  const bmThreshold = /^\d+$/.test(bmThresholdRaw) ? Number.parseInt(bmThresholdRaw, 10) : null;
  const pending = pr.status === "PENDING_APPROVAL" || pr.status === "SUBMITTED";
  const canDecide =
    pending &&
    canApprove &&
    pr.requestedById !== auth.userId &&
    (auth.role === "CHIEF" ||
      (auth.role === "BUILDING_MANAGER" &&
        bmThreshold !== null &&
        Number(pr.totalEstimatedCost ?? 0) >= bmThreshold));

  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> /{" "}
        <Link href="/inventory/purchase-requests">Purchase Requests</Link> /{" "}
        <span aria-current="page">{pr.requestNumber}</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>{pr.requestNumber}</h1>
          <p>
            {pr.building.code} — {pr.building.name} · Diajukan oleh {pr.requestedBy.name} ·{" "}
            {formatWibDateTime(pr.createdAt)}
          </p>
          <div className="wo-header-badges">
            <span className={statusClass(pr.status)}>
              {PURCHASE_REQUEST_STATUS_LABELS[pr.status]}
            </span>
          </div>
        </div>
        <div className="asset-header-actions">
          <Link href="/inventory/purchase-requests" className="secondary-button">Kembali</Link>
        </div>
      </div>

      <section className="asset-panel wo-panel">
        <h2>Detail Purchase Request</h2>
        <dl className="detail-list">
          <div className="detail-row"><dt>Gedung</dt><dd>{pr.building.name}</dd></div>
          <div className="detail-row"><dt>Pemohon</dt><dd>{pr.requestedBy.name}</dd></div>
          <div className="detail-row"><dt>Dibutuhkan Sebelum</dt><dd>{formatWibDate(pr.neededBy)}</dd></div>
          <div className="detail-row"><dt>Estimasi Total</dt><dd>{formatRupiah(pr.totalEstimatedCost)}</dd></div>
          <div className="detail-row"><dt>Catatan</dt><dd>{pr.notes ?? "—"}</dd></div>
          <div className="detail-row"><dt>Status</dt><dd>{PURCHASE_REQUEST_STATUS_LABELS[pr.status]}</dd></div>
          <div className="detail-row">
            <dt>Keputusan</dt>
            <dd>
              {pr.approvedBy
                ? `${pr.approvedBy.name} · ${formatWibDateTime(pr.approvedAt)}${pr.decisionNote ? ` · ${pr.decisionNote}` : ""}`
                : "Belum diputuskan"}
            </dd>
          </div>
        </dl>
        {canDecide && (
          <div className="inv-opname-actions">
            <DecisionButtons url={`/api/inventory/purchase-requests/${pr.id}/approve`} />
          </div>
        )}
        <h3>Item</h3>
        <div className="table-wrap">
          <table className="data-table inv-table">
            <thead>
              <tr><th>Part</th><th>Qty</th><th>Unit Cost</th><th>Catatan</th></tr>
            </thead>
            <tbody>
              {pr.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link href={`/inventory/parts/${item.partId}`}>{item.part.code}</Link>
                    <small>{item.part.name}</small>
                  </td>
                  <td>{item.qty} {item.part.unit}</td>
                  <td>{formatRupiah(item.unitCost)}</td>
                  <td>{item.notes ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
