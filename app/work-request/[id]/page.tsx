import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { getWr, getWrHistory } from "@/lib/work-requests/service";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type WrPriority,
} from "@/lib/work-requests/rules";
import { WrDetailActions } from "../wr-client";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

const ACTION_LABELS: Record<string, string> = {
  WR_CREATE: "Work Request dibuat",
  WR_UPDATE: "Data diperbarui",
  WR_CORRECT: "Koreksi data",
  WR_APPROVE: "Disetujui",
  WR_REJECT: "Ditolak",
  WR_MERGE: "Digabung ke Work Request lain",
  WR_ASSET_LINK: "Tautan aset diperbarui",
  WR_CONVERT: "Dikonversi ke Work Order",
  WR_ATTACHMENT_ADD: "Lampiran ditambahkan",
  WR_ATTACHMENT_DELETE: "Lampiran dihapus",
};

type WrDetailPageProps = {
  params: Promise<{ id: string }>;
};

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asPriority(value: unknown): WrPriority | null {
  return typeof value === "string" && value in PRIORITY_LABELS ? (value as WrPriority) : null;
}

function StatusPill({ status }: { status: keyof typeof STATUS_LABELS }) {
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

export default async function WrDetailPage({ params }: WrDetailPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "wr:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat Work Request."
      />
    );
  }

  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (id === null) return notFound();

  const result = await getWr(auth, id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return notFound();
    return (
      <AccessDenied
        title="Tidak dapat melihat Work Request"
        message={result.message ?? "Work Request di luar scope akses Anda."}
      />
    );
  }

  const wr = result.data;
  const canTriage = hasPermission(auth, "wr:triage");
  const canCorrect = hasPermission(auth, "wr:correct");
  const isRequester = wr.requesterId === auth.userId;
  const canEditOwn = isRequester && hasPermission(auth, "wr:update-own") && wr.status === "NEW";
  const canEditCorrect = canCorrect && wr.status !== "CONVERTED";
  const canEdit = canEditOwn || canEditCorrect;
  const canApprove = canTriage && wr.status === "NEW" && wr.requesterId !== auth.userId;
  const canReject = canTriage && (wr.status === "NEW" || wr.status === "APPROVED");
  const canMerge = canTriage && wr.status === "NEW";
  const canConvert = hasPermission(auth, "wr:convert") && wr.status === "APPROVED";
  const canLinkAsset = canTriage && (wr.status === "NEW" || wr.status === "APPROVED");
  const canViewHistory = hasPermission(auth, "wr:history");
  const canUpload =
    (isRequester && wr.status === "NEW") ||
    (canTriage && (wr.status === "NEW" || wr.status === "APPROVED"));

  const historyResult = canViewHistory
    ? await getWrHistory(auth, wr.id, { page: 1, pageSize: 50 })
    : null;
  const historyRows = historyResult?.ok ? historyResult.data.rows : [];
  const historyTotal = historyResult?.ok ? historyResult.data.total : 0;

  const requestedPriority =
    historyRows
      .slice()
      .reverse()
      .map((row) => (row.action === "WR_APPROVE" && isRecord(row.before) ? asPriority(row.before.priority) : null))
      .find((value): value is WrPriority => value !== null) ?? wr.priority;
  const validatedPriority: WrPriority | null =
    wr.status === "APPROVED" || wr.status === "CONVERTED" ? wr.priority : null;
  const triagedBy = "triagedBy" in wr ? wr.triagedBy : null;
  const triagedAt = "triagedAt" in wr ? wr.triagedAt : null;
  const convertedAt = "convertedAt" in wr ? wr.convertedAt : null;
  const chronologicalHistory = historyRows.slice().reverse();

  return (
    <main id="main-content" className="asset-page wr-page wrx-page wrx-detail-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/work-request">Work Request</Link> / <span aria-current="page">{wr.wrNumber}</span>
      </nav>

      <header className="wrx-detail-head">
        <div className="wrx-detail-head-main">
          <div className="wrx-detail-title-row">
            <h1 className="wrx-num">{wr.wrNumber}</h1>
            <StatusPill status={wr.status} />
          </div>
          <p className="wrx-detail-desc">{wr.description}</p>
          <div className="wrx-detail-meta">
            <span className="wrx-priority-line">
              <span className="wrx-meta-label">Prioritas diajukan</span>
              <PriorityBadge priority={requestedPriority} />
            </span>
            <span className="wrx-priority-line">
              <span className="wrx-meta-label">Prioritas tervalidasi</span>
              {validatedPriority ? (
                <PriorityBadge priority={validatedPriority} />
              ) : (
                <span className="wrx-muted">{wr.status === "NEW" ? "Menunggu review" : "Tidak divalidasi"}</span>
              )}
            </span>
            <span className="wrx-priority-line">
              <span className="wrx-meta-label">Work Order</span>
              {wr.convertedWoId !== null ? (
                <Link href={`/work-order/${wr.convertedWoId}`} className="wrx-linked">
                  WO #{wr.convertedWoId}
                </Link>
              ) : (
                <span className="wrx-muted">Belum terhubung</span>
              )}
            </span>
          </div>
        </div>
        <div className="wrx-head-actions">
          <Link href="/work-request" className="secondary-button">
            Kembali ke Daftar
          </Link>
          {canEdit && (
            <Link href={`/work-request/${wr.id}/edit`} className="secondary-button">
              {canEditCorrect && !canEditOwn ? "Koreksi" : "Ubah"}
            </Link>
          )}
        </div>
      </header>

      <div className="wrx-detail-grid">
        <div className="wrx-detail-main">
          <section className="wrx-panel" aria-labelledby="requester-heading">
            <div className="wrx-panel-head">
              <div>
                <span className="wrx-eyebrow">Laporan asli</span>
                <h2 id="requester-heading">Original Requester Input</h2>
              </div>
              <span className="wrx-num wrx-muted">{wr.requester.name}</span>
            </div>
            <dl className="detail-list wrx-detail-list">
              <div className="detail-row">
                <dt>Deskripsi masalah</dt>
                <dd className="wrx-pre">{wr.description}</dd>
              </div>
              <div className="detail-row">
                <dt>Pelapor</dt>
                <dd>{wr.requester.name}</dd>
              </div>
              <div className="detail-row">
                <dt>Diajukan</dt>
                <dd className="wrx-num">{dateFormatter.format(new Date(wr.createdAt))} WIB</dd>
              </div>
              <div className="detail-row">
                <dt>Diperbarui</dt>
                <dd className="wrx-num">{dateFormatter.format(new Date(wr.updatedAt))} WIB</dd>
              </div>
              <div className="detail-row">
                <dt>Lokasi</dt>
                <dd>
                  {wr.building.name}, {wr.floor.name}
                  {wr.room ? `, ${wr.room.name}` : ""}
                </dd>
              </div>
              {wr.locationNote && (
                <div className="detail-row">
                  <dt>Catatan Lokasi</dt>
                  <dd>{wr.locationNote}</dd>
                </div>
              )}
              <div className="detail-row">
                <dt>Aset Terkait</dt>
                <dd>
                  {wr.asset ? (
                    <Link href={`/assets/${encodeURIComponent(wr.asset.code)}`} className="asset-link">
                      {wr.asset.code} — {wr.asset.name}
                    </Link>
                  ) : (
                    <span className="wrx-muted">Tidak terkait aset</span>
                  )}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Prioritas diajukan</dt>
                <dd>
                  <PriorityBadge priority={requestedPriority} />
                </dd>
              </div>
              <div className="detail-row">
                <dt>Lampiran</dt>
                <dd className="wrx-num">{wr.attachments.length} dari 5</dd>
              </div>
            </dl>
          </section>

          <section className="wrx-panel" aria-labelledby="resolution-heading">
            <div className="wrx-panel-head">
              <div>
                <span className="wrx-eyebrow">Tindak lanjut</span>
                <h2 id="resolution-heading">Resolution / WO Integration</h2>
              </div>
            </div>
            <div className="wrx-resolution-list">
              {wr.status === "CONVERTED" && wr.convertedWoId !== null && (
                <div className="wrx-resolution-item">
                  <strong>Work Request telah dikonversi</strong>
                  <p>
                    Work Order terkait:{" "}
                    <Link href={`/work-order/${wr.convertedWoId}`} className="wrx-linked">
                      WO #{wr.convertedWoId}
                    </Link>
                    {convertedAt ? ` · ${dateFormatter.format(new Date(convertedAt))} WIB` : ""}
                  </p>
                </div>
              )}
              {wr.mergedInto && (
                <div className="wrx-resolution-item">
                  <strong>Digabung ke Work Request lain</strong>
                  <p>
                    <Link href={`/work-request/${wr.mergedInto.id}`} className="wrx-linked">
                      {wr.mergedInto.wrNumber}
                    </Link>{" "}
                    <span className="wrx-muted">({STATUS_LABELS[wr.mergedInto.status]})</span>
                  </p>
                </div>
              )}
              {wr.duplicates.length > 0 && (
                <div className="wrx-resolution-item">
                  <strong>Digabung ke Work Request ini</strong>
                  <ul className="wr-duplicate-list">
                    {wr.duplicates.map((dup) => (
                      <li key={dup.id}>
                        <Link href={`/work-request/${dup.id}`} className="wr-number">
                          {dup.wrNumber}
                        </Link>
                        <StatusPill status={dup.status} />
                        <span className="wr-duplicate-desc">{dup.description}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {wr.status !== "CONVERTED" && !wr.mergedInto && wr.duplicates.length === 0 && (
                <p className="wrx-empty-inline">
                  {wr.status === "APPROVED"
                    ? "Work Request siap dikonversi menjadi Work Order."
                    : wr.status === "REJECTED"
                      ? "Work Request ditolak dan tidak ditindaklanjuti."
                      : "Belum ada integrasi Work Order maupun penggabungan."}
                </p>
              )}
            </div>
          </section>
        </div>

        <aside className="wrx-detail-side">
          <section className="wrx-panel" aria-labelledby="triage-heading">
            <div className="wrx-panel-head">
              <div>
                <span className="wrx-eyebrow">Validasi reviewer</span>
                <h2 id="triage-heading">Reviewer Triage &amp; Assessment</h2>
              </div>
            </div>
            <dl className="detail-list wrx-detail-list">
              <div className="detail-row">
                <dt>Status</dt>
                <dd>
                  <StatusPill status={wr.status} />
                </dd>
              </div>
              <div className="detail-row">
                <dt>Prioritas diajukan</dt>
                <dd>
                  <PriorityBadge priority={requestedPriority} />
                </dd>
              </div>
              <div className="detail-row">
                <dt>Prioritas tervalidasi</dt>
                <dd>
                  {validatedPriority ? (
                    <PriorityBadge priority={validatedPriority} />
                  ) : (
                    <span className="wrx-muted">
                      {wr.status === "NEW" ? "Menunggu review" : "Tidak divalidasi"}
                    </span>
                  )}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Ditriase oleh</dt>
                <dd>
                  {triagedBy ? (
                    <>
                      {triagedBy.name}
                      {triagedAt ? (
                        <span className="wrx-num wrx-block-meta">
                          {dateFormatter.format(new Date(triagedAt))} WIB
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="wrx-muted">Belum ditriase</span>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section className="wrx-panel" aria-labelledby="approval-heading">
            <div className="wrx-panel-head">
              <div>
                <span className="wrx-eyebrow">Keputusan</span>
                <h2 id="approval-heading">Approval Record</h2>
              </div>
            </div>
            {wr.decisionNote ? (
              <div className={`wrx-decision-note ${wr.status === "REJECTED" ? "wrx-decision-rejected" : ""}`}>
                <span className="wrx-meta-label">
                  {wr.status === "REJECTED" ? "Alasan penolakan" : "Catatan keputusan"}
                </span>
                <p>{wr.decisionNote}</p>
              </div>
            ) : (
              <p className="wrx-empty-inline">
                {wr.status === "NEW" ? "Belum ada keputusan approval." : "Tidak ada catatan keputusan."}
              </p>
            )}
            <dl className="detail-list wrx-detail-list wrx-approval-meta">
              <div className="detail-row">
                <dt>Keputusan</dt>
                <dd>{STATUS_LABELS[wr.status]}</dd>
              </div>
              <div className="detail-row">
                <dt>Aktor review</dt>
                <dd>{triagedBy?.name ?? <span className="wrx-muted">Belum ada</span>}</dd>
              </div>
              <div className="detail-row">
                <dt>Waktu review</dt>
                <dd className="wrx-num">
                  {triagedAt ? `${dateFormatter.format(new Date(triagedAt))} WIB` : "—"}
                </dd>
              </div>
            </dl>
          </section>

          <section className="wrx-panel wrx-action-panel" aria-labelledby="actions-heading">
            <div className="wrx-panel-head">
              <div>
                <span className="wrx-eyebrow">Aksi kontekstual</span>
                <h2 id="actions-heading">Tindakan</h2>
              </div>
            </div>
            <WrDetailActions
              wr={wr}
              canApprove={canApprove}
              canReject={canReject}
              canMerge={canMerge}
              canConvert={canConvert}
              canLinkAsset={canLinkAsset}
              canUpload={canUpload}
              canDeleteAnyAttachment={canCorrect}
              canUseAssetOptions={hasPermission(auth, "asset.view")}
              isRequester={isRequester}
            />
          </section>
        </aside>

        <section className="wrx-panel wrx-timeline-panel" aria-labelledby="history-heading">
          <div className="wrx-panel-head">
            <div>
              <span className="wrx-eyebrow">Audit trail</span>
              <h2 id="history-heading">Timeline &amp; Riwayat Perubahan</h2>
            </div>
            {canViewHistory && (
              <Link
                href={`/api/work-requests/${wr.id}/history`}
                className="wrx-raw-link"
                target="_blank"
                rel="noopener noreferrer"
              >
                Lihat JSON
              </Link>
            )}
          </div>
          {!canViewHistory ? (
            <p className="wrx-empty-inline">Anda tidak memiliki izin melihat riwayat audit.</p>
          ) : chronologicalHistory.length === 0 ? (
            <p className="wrx-empty-inline">Belum ada riwayat audit.</p>
          ) : (
            <>
              <ol className="wrx-timeline">
                {chronologicalHistory.map((row) => (
                  <li key={row.id}>
                    <span className="wrx-timeline-dot" aria-hidden="true" />
                    <div className="wrx-timeline-body">
                      <div className="wrx-timeline-top">
                        <strong>{ACTION_LABELS[row.action] ?? row.action}</strong>
                        <time className="wrx-num" dateTime={row.createdAt}>
                          {dateFormatter.format(new Date(row.createdAt))} WIB
                        </time>
                      </div>
                      <span className="wrx-timeline-actor">{row.actorName ?? "Sistem"}</span>
                      {row.reason && <p className="wrx-timeline-reason">{row.reason}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              {historyTotal > chronologicalHistory.length && (
                <p className="wrx-empty-inline">
                  Menampilkan {chronologicalHistory.length} dari {historyTotal} catatan terbaru.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
