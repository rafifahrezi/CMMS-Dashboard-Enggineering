import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  type WoPhotoKind,
} from "@/lib/work-orders/rules";
import { getWo } from "@/lib/work-orders/service";
import { WoDetailActions, type WoDetailPermissions } from "../wo-client";
import WoPartsPanel from "../wo-parts-panel";
import { getInventoryParts } from "@/lib/inventory/page-data";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

type WorkOrderDetailPageProps = {
  params: Promise<{ id: string }>;
};

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Belum tercatat";
  return `${dateFormatter.format(new Date(value))} WIB`;
}

function NotRecorded({ label }: { label: string }) {
  return (
    <p className="wo-muted" aria-label={`${label} belum tersedia`}>
      Belum tercatat — modul terkait belum tersedia pada fase ini.
    </p>
  );
}

export default async function WorkOrderDetailPage({ params }: WorkOrderDetailPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "wo:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat Work Order."
      />
    );
  }

  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (id === null) return notFound();

  const result = await getWo(auth, id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return notFound();
    return (
      <AccessDenied
        title="Tidak dapat melihat Work Order"
        message={result.message ?? "Work Order di luar scope akses Anda."}
      />
    );
  }
  const wo = result.data;

  const permissions: WoDetailPermissions = {
    canUpdate: hasPermission(auth, "wo:update"),
    canExecute: hasPermission(auth, "wo:execute"),
    canAssign: hasPermission(auth, "wo:assign"),
    canVerify: hasPermission(auth, "wo:verify"),
    canClose: hasPermission(auth, "wo:close"),
    canCloseAny: hasPermission(auth, "wo:close-any"),
    canCancel: hasPermission(auth, "wo:cancel"),
    canCancelAny: hasPermission(auth, "wo:cancel-any"),
    canApprove: hasPermission(auth, "wo:approve"),
    canCorrect: hasPermission(auth, "wo:correct"),
    canReadCost: hasPermission(auth, "wo:cost-read"),
    userId: auth.userId,
    role: auth.role,
  };
  const canReadCost = permissions.canReadCost;
  const canOpenInventory = hasPermission(auth, "inv:read");
  const canEditParts =
    !["CLOSED", "CANCELLED", "DONE", "VERIFIED"].includes(wo.status) &&
    ((wo.assigneeId === auth.userId && hasPermission(auth, "wo:execute")) ||
      hasPermission(auth, "wo:update"));
  const partOptions = canEditParts ? await getInventoryParts(true) : [];
  const canOpenWr = hasPermission(auth, "wr:read");
  const canOpenAsset = hasPermission(auth, "asset.read");
  const attachmentsByKind: Record<WoPhotoKind, typeof wo.attachments> = {
    BEFORE: wo.attachments.filter((att) => att.kind === "BEFORE"),
    AFTER: wo.attachments.filter((att) => att.kind === "AFTER"),
    OTHER: wo.attachments.filter((att) => att.kind === "OTHER"),
  };
  const approvals = "approvals" in wo ? wo.approvals : [];
  const estimatedCost = "estimatedCost" in wo ? wo.estimatedCost : null;
  const actualCost = "actualCost" in wo ? wo.actualCost : null;
  const completedTasks = wo.tasks.filter((task) => task.isDone).length;

  return (
    <main id="main-content" className="asset-page wr-page wo-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Maintenance</span> / <Link href="/work-order">Work Orders</Link> /{" "}
        <span aria-current="page">{wo.woNumber}</span>
      </nav>

      <div className="page-heading asset-page-header">
        <div>
          <h1>
            {wo.woNumber} · {wo.title}
          </h1>
          <p>
            {wo.asset.code} — {wo.asset.name} · {wo.building.name} / {wo.asset.floor.name}
            {wo.asset.room ? ` / ${wo.asset.room.name}` : ""} · {TYPE_LABELS[wo.type]}
          </p>
          <div className="wo-header-badges">
            <span className={`wr-badge wr-badge-large wo-status-${wo.status.toLowerCase()}`}>
              {STATUS_LABELS[wo.status]}
            </span>
            <span className={`wr-badge wr-badge-large wr-priority-${wo.priority.toLowerCase()}`}>
              {wo.priority === "CRITICAL" ? "⚠ " : ""}
              {PRIORITY_LABELS[wo.priority]}
            </span>
            {wo.isEmergency && <span className="wr-badge wr-badge-large wr-priority-critical">Darurat</span>}
            {wo.requiresShutdown && <span className="wr-badge wr-badge-large wr-priority-high">Shutdown</span>}
            {wo.dueAt && (
              <span className="wr-badge wr-badge-large">Tenggat {formatDate(wo.dueAt)}</span>
            )}
          </div>
        </div>
        <div className="asset-header-actions">
          <Link href="/work-order" className="secondary-button">
            Kembali ke Daftar
          </Link>
        </div>
      </div>

      <WoDetailActions wo={wo} permissions={permissions} />

      <nav className="wo-section-nav" aria-label="Bagian detail Work Order">
        <a href="#overview">Overview</a>
        <a href="#execution">Execution</a>
        <a href="#resources">Resources</a>
        <a href="#approval">Approval &amp; Verification</a>
        <a href="#activity">Activity</a>
      </nav>

      <div className="wr-detail-grid">
        <div className="wr-main-column">
          <section id="overview" className="asset-panel wo-panel" aria-labelledby="wo-overview-heading">
            <h2 id="wo-overview-heading">Overview</h2>
            <h3>1. Informasi Umum</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Nomor WO</dt>
                <dd>{wo.woNumber}</dd>
              </div>
              <div className="detail-row">
                <dt>Judul</dt>
                <dd>{wo.title}</dd>
              </div>
              <div className="detail-row">
                <dt>Tipe</dt>
                <dd>{TYPE_LABELS[wo.type]}</dd>
              </div>
              <div className="detail-row">
                <dt>Prioritas</dt>
                <dd>{PRIORITY_LABELS[wo.priority]}</dd>
              </div>
              <div className="detail-row">
                <dt>Status</dt>
                <dd>{STATUS_LABELS[wo.status]}</dd>
              </div>
              <div className="detail-row">
                <dt>Dibuat</dt>
                <dd>
                  {formatDate(wo.createdAt)} oleh {wo.createdBy.name}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Terakhir diperbarui</dt>
                <dd>{formatDate(wo.updatedAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>Tenggat</dt>
                <dd>{formatDate(wo.dueAt)}</dd>
              </div>
            </dl>

            <h3>2. Sumber Work Request</h3>
            {wo.wr ? (
              <dl className="detail-list">
                <div className="detail-row">
                  <dt>Work Request</dt>
                  <dd>
                    {canOpenWr ? (
                      <Link href={`/work-request/${wo.wr.id}`}>{wo.wr.wrNumber}</Link>
                    ) : (
                      wo.wr.wrNumber
                    )}{" "}
                    · {wo.wr.status}
                  </dd>
                </div>
                <div className="detail-row">
                  <dt>Laporan sumber</dt>
                  <dd className="wr-description-text">{wo.wr.description}</dd>
                </div>
                <div className="detail-row">
                  <dt>Jadwal PM</dt>
                  <dd>{wo.pmScheduleId ? `#${wo.pmScheduleId}` : "Bukan dari PM"}</dd>
                </div>
              </dl>
            ) : (
              <p className="wo-muted">
                Tidak berasal dari Work Request. {wo.pmScheduleId ? `PM #${wo.pmScheduleId}.` : "Dibuat manual."}
              </p>
            )}

            <h3>3. Aset &amp; Lokasi</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Aset</dt>
                <dd>
                  {canOpenAsset ? (
                    <Link href={`/assets/${wo.asset.code}`}>
                      {wo.asset.code} — {wo.asset.name}
                    </Link>
                  ) : (
                    `${wo.asset.code} — ${wo.asset.name}`
                  )}{" "}
                  ({wo.asset.status})
                </dd>
              </div>
              <div className="detail-row">
                <dt>Lokasi</dt>
                <dd>
                  {wo.building.name}, {wo.asset.floor.name}
                  {wo.asset.room ? `, ${wo.asset.room.name}` : " (tanpa ruang)"}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Equipment family</dt>
                <dd>{wo.asset.equipmentFamily ?? "—"}</dd>
              </div>
            </dl>

            <h3>4. Masalah</h3>
            <p className="wr-description-text">
              {wo.description && wo.description.trim().length > 0
                ? wo.description
                : "Deskripsi masalah belum diisi."}
            </p>

            <h3>5. Instruksi</h3>
            <p className="wo-muted">
              Instruksi kerja mengikuti uraian masalah dan checklist tugas di bagian Execution.
            </p>

            <h3>6. Penugasan</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Petugas</dt>
                <dd>{wo.assignee?.name ?? "Belum ditugaskan"}</dd>
              </div>
              <div className="detail-row">
                <dt>Dibuat oleh</dt>
                <dd>{wo.createdBy.name}</dd>
              </div>
            </dl>
          </section>

          <section id="execution" className="asset-panel wo-panel" aria-labelledby="wo-execution-heading">
            <h2 id="wo-execution-heading">Execution</h2>
            <h3>7. Checklist ({completedTasks}/{wo.tasks.length} selesai)</h3>
            {wo.tasks.length === 0 ? (
              <p className="wo-muted">Belum ada tugas checklist.</p>
            ) : (
              <ul className="wo-checklist wo-checklist-readonly">
                {wo.tasks.map((task) => (
                  <li key={task.id}>
                    <span aria-hidden="true">{task.isDone ? "☑" : "☐"}</span>{" "}
                    <span>
                      {task.seq}. {task.description}
                      {task.isRequired ? " *" : ""}
                    </span>
                    <small>
                      {task.isDone
                        ? `Selesai ${formatDate(task.doneAt)}${task.doneBy ? ` oleh ${task.doneBy.name}` : ""}`
                        : task.isRequired
                          ? "Wajib"
                          : "Opsional"}
                      {task.note ? ` · Catatan: ${task.note}` : ""}
                    </small>
                  </li>
                ))}
              </ul>
            )}

            <h3>8. Temuan</h3>
            <p className="wo-muted">
              {wo.completionNote ? wo.completionNote : "Belum ada temuan terpisah yang tercatat."}
            </p>

            <h3>9. Pekerjaan Aktual</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Mulai pertama</dt>
                <dd>{formatDate(wo.startedAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>Disubmit selesai</dt>
                <dd>{formatDate(wo.doneAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>Rework</dt>
                <dd>{wo.reworkCount}x</dd>
              </div>
              {wo.waitingReason && (
                <div className="detail-row">
                  <dt>Alasan menunggu part</dt>
                  <dd>{wo.waitingReason}</dd>
                </div>
              )}
              {wo.cancelReason && (
                <div className="detail-row">
                  <dt>Alasan pembatalan</dt>
                  <dd>{wo.cancelReason}</dd>
                </div>
              )}
            </dl>

            <h3>10. Dokumentasi BEFORE / AFTER</h3>
            {(["BEFORE", "AFTER", "OTHER"] as const).map((kind) => (
              <div key={kind} className="wo-photo-group">
                <h4>
                  {kind} ({attachmentsByKind[kind].length})
                </h4>
                {attachmentsByKind[kind].length === 0 ? (
                  <p className="wo-muted">Belum ada foto {kind}.</p>
                ) : (
                  <div className="wr-attachments-grid">
                    {attachmentsByKind[kind].map((att) => (
                      <a
                        key={att.id}
                        className="wr-attachment-card"
                        href={`/api/work-orders/${wo.id}/attachments/${att.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <div className="wr-attachment-preview" aria-hidden="true">
                          ▣
                        </div>
                        <div className="wr-attachment-info">
                          <span className="wr-attachment-name">{att.originalName}</span>
                          <span className="wr-attachment-meta">
                            {Math.round(att.sizeBytes / 1024)} KB · {att.uploadedBy.name} ·{" "}
                            {formatDate(att.createdAt)}
                          </span>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>

          <section id="resources" className="asset-panel wo-panel" aria-labelledby="wo-resources-heading">
            <h2 id="wo-resources-heading">Resources</h2>
            <h3>11. Tenaga Kerja</h3>
            <NotRecorded label="Data tenaga kerja terperinci" />
            <h3>12. Jam Kerja</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Mulai</dt>
                <dd>{formatDate(wo.startedAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>Durasi aktual</dt>
                <dd>
                  {wo.startedAt && wo.doneAt
                    ? `${Math.max(
                        0,
                        Math.round(
                          (new Date(wo.doneAt).getTime() - new Date(wo.startedAt).getTime()) / 60000,
                        ),
                      )} menit`
                    : "Belum tersedia"}
                </dd>
              </div>
            </dl>
            <h3>13. Part</h3>
            <WoPartsPanel
              woId={wo.id}
              partsUsed={wo.partsUsed}
              partOptions={partOptions}
              canEdit={canEditParts}
              canOpenInventory={canOpenInventory}
            />
            <h3>14. Estimasi &amp; Biaya Aktual</h3>
            {canReadCost ? (
              <dl className="detail-list">
                <div className="detail-row">
                  <dt>Estimasi biaya</dt>
                  <dd>{estimatedCost ? `Rp ${estimatedCost}` : "Belum diisi"}</dd>
                </div>
                <div className="detail-row">
                  <dt>Biaya aktual</dt>
                  <dd>{actualCost ? `Rp ${actualCost}` : "Belum diisi"}</dd>
                </div>
              </dl>
            ) : (
              <p className="wo-muted">Anda tidak memiliki izin melihat data biaya.</p>
            )}
          </section>

          <section id="approval" className="asset-panel wo-panel" aria-labelledby="wo-approval-heading">
            <h2 id="wo-approval-heading">Approval &amp; Verification</h2>
            <h3>15. Riwayat Persetujuan</h3>
            {!canReadCost ? (
              <p className="wo-muted">Anda tidak memiliki izin melihat data persetujuan.</p>
            ) : approvals.length === 0 ? (
              <p className="wo-muted">Tidak ada persyaratan persetujuan untuk Work Order ini.</p>
            ) : (
              <dl className="detail-list">
                {approvals.map((approval) => (
                  <div key={approval.id} className="detail-row">
                    <dt>{approval.requiredRole === "BUILDING_MANAGER" ? "Building Manager" : "Chief"}</dt>
                    <dd>
                      {approval.status}
                      {approval.decidedBy ? ` oleh ${approval.decidedBy.name}` : ""}
                      {approval.decidedAt ? ` · ${formatDate(approval.decidedAt)}` : ""}
                      {approval.note ? ` · ${approval.note}` : ""}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <h3>16. Verifikasi &amp; Penutupan</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Diverifikasi oleh</dt>
                <dd>
                  {wo.verifiedBy
                    ? `${wo.verifiedBy.name} · ${formatDate(wo.verifiedAt)}`
                    : "Belum diverifikasi"}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Ditutup oleh</dt>
                <dd>
                  {wo.closedBy ? `${wo.closedBy.name} · ${formatDate(wo.closedAt)}` : "Belum ditutup"}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Catatan penyelesaian</dt>
                <dd>{wo.completionNote ?? "Belum ada"}</dd>
              </div>
            </dl>
          </section>
        </div>

        <aside className="wr-context-column">
          <section id="activity" className="asset-panel wo-panel" aria-labelledby="wo-activity-heading">
            <h2 id="wo-activity-heading">Activity</h2>
            <h3>17. Riwayat Status &amp; Koreksi</h3>
            {wo.statusLogs.length === 0 ? (
              <p className="wo-muted">Belum ada riwayat status.</p>
            ) : (
              <ol className="wo-timeline">
                {wo.statusLogs.map((log) => (
                  <li key={log.id}>
                    <strong>
                      {log.fromStatus ? `${STATUS_LABELS[log.fromStatus]} → ` : ""}
                      {STATUS_LABELS[log.toStatus]}
                    </strong>
                    <span>
                      {formatDate(log.createdAt)} · {log.actor.name}
                    </span>
                    {log.reason && <span>Alasan: {log.reason}</span>}
                  </li>
                ))}
              </ol>
            )}
            <p className="wo-muted">
              Perubahan non-status (edit, penugasan, approval, lampiran, koreksi) dicatat di audit log
              dan hanya dapat dilihat oleh pemegang izin audit.
            </p>
          </section>

          <section className="asset-panel wo-panel" aria-labelledby="wo-related-heading">
            <h2 id="wo-related-heading">Related Records</h2>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Work Request</dt>
                <dd>
                  {wo.wr && canOpenWr ? (
                    <Link href={`/work-request/${wo.wr.id}`}>{wo.wr.wrNumber}</Link>
                  ) : (
                    wo.wr?.wrNumber ?? "—"
                  )}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Aset</dt>
                <dd>
                  {canOpenAsset ? (
                    <Link href={`/assets/${wo.asset.code}`}>{wo.asset.code}</Link>
                  ) : (
                    wo.asset.code
                  )}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </main>
  );
}
