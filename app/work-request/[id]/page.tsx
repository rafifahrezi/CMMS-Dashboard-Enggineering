import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { getWr } from "@/lib/work-requests/service";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "@/lib/work-requests/rules";
import { WrDetailActions } from "../wr-client";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

type WrDetailPageProps = {
  params: Promise<{ id: string }>;
};

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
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

  return (
    <main id="main-content" className="asset-page wr-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/work-request">Work Request</Link> / <span aria-current="page">{wr.wrNumber}</span>
      </nav>

      <div className="page-heading asset-page-header">
        <div>
          <h1>
            {wr.wrNumber}{" "}
            <span className={`wr-badge wr-status-${wr.status.toLowerCase()} wr-badge-large`}>
              {STATUS_LABELS[wr.status]}
            </span>
          </h1>
          <p className="wr-description-text">{wr.description}</p>
        </div>
        <div className="asset-header-actions">
          <Link href="/work-request" className="secondary-button">
            Kembali ke Daftar
          </Link>
          {canEdit && (
            <Link href={`/work-request/${wr.id}/edit`} className="secondary-button">
              {canEditCorrect && !canEditOwn ? "Koreksi" : "Ubah"}
            </Link>
          )}
        </div>
      </div>

      <div className="wr-detail-grid">
        <div className="wr-main-column">
          <section className="asset-panel" aria-labelledby="detail-heading">
            <h2 id="detail-heading">Detail Laporan</h2>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Prioritas</dt>
                <dd>
                  <span className={`wr-badge wr-priority-${wr.priority.toLowerCase()}`}>
                    {wr.priority === "CRITICAL" ? "⚠ " : ""}
                    {PRIORITY_LABELS[wr.priority]}
                  </span>
                </dd>
              </div>
              <div className="detail-row">
                <dt>Permintaan oleh</dt>
                <dd>{wr.requester.name}</dd>
              </div>
              <div className="detail-row">
                <dt>Dibuat</dt>
                <dd>{dateFormatter.format(new Date(wr.createdAt))} WIB</dd>
              </div>
              <div className="detail-row">
                <dt>Diperbarui</dt>
                <dd>{dateFormatter.format(new Date(wr.updatedAt))} WIB</dd>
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
                    "Tidak terkait aset"
                  )}
                </dd>
              </div>
              {"triagedBy" in wr && wr.triagedBy && (
                <div className="detail-row">
                  <dt>Ditriase oleh</dt>
                  <dd>
                    {wr.triagedBy.name}
                    {wr.triagedAt ? ` · ${dateFormatter.format(new Date(wr.triagedAt))} WIB` : ""}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {wr.status === "REJECTED" && wr.decisionNote && (
            <section className="asset-panel wr-rejection-banner" aria-labelledby="rejection-heading">
              <h2 id="rejection-heading">Alasan Penolakan</h2>
              <p>{wr.decisionNote}</p>
            </section>
          )}

          {wr.status === "CONVERTED" && wr.convertedWoId !== null && (
            <section className="asset-panel asset-banner-neutral" aria-labelledby="converted-heading">
              <h2 id="converted-heading">Terkonversi</h2>
              <p>Work Request telah dikonversi ke Work Order #{wr.convertedWoId}.</p>
            </section>
          )}

          {wr.mergedInto && (
            <section className="asset-panel asset-banner-neutral" aria-labelledby="merged-heading">
              <h2 id="merged-heading">Digabung ke</h2>
              <Link href={`/work-request/${wr.mergedInto.id}`} className="secondary-button">
                {wr.mergedInto.wrNumber} ({STATUS_LABELS[wr.mergedInto.status]})
              </Link>
            </section>
          )}

          {wr.duplicates.length > 0 && (
            <section className="asset-panel" aria-labelledby="duplicates-heading">
              <h2 id="duplicates-heading">Digabung ke sini</h2>
              <ul className="wr-duplicate-list">
                {wr.duplicates.map((dup) => (
                  <li key={dup.id}>
                    <Link href={`/work-request/${dup.id}`}>{dup.wrNumber}</Link>
                    <span className={`wr-badge wr-status-${dup.status.toLowerCase()}`}>
                      {STATUS_LABELS[dup.status]}
                    </span>
                    <span className="wr-duplicate-desc">{dup.description}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {wr.attachments.length > 0 && (
            <section className="asset-panel" aria-labelledby="attachments-heading">
              <h2 id="attachments-heading">Lampiran ({wr.attachments.length}/5)</h2>
              <div className="wr-attachments-grid">
                {wr.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={`/api/work-requests/${wr.id}/attachments/${att.id}`}
                    className="wr-attachment-card"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <div className="wr-attachment-preview" aria-hidden="true">
                      🖼
                    </div>
                    <div className="wr-attachment-info">
                      <span className="wr-attachment-name">{att.originalName}</span>
                      <span className="wr-attachment-meta">
                        {(att.sizeBytes / 1024).toFixed(1)} KB · {att.uploadedBy.name}
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="wr-context-column">
          <section className="asset-panel wr-action-panel" aria-labelledby="actions-heading">
            <h2 id="actions-heading">Tindakan</h2>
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

          {canViewHistory && (
            <section className="asset-panel" aria-labelledby="history-heading">
              <h2 id="history-heading">Riwayat</h2>
              <Link href={`/api/work-requests/${wr.id}/history`} className="secondary-button" target="_blank" rel="noopener noreferrer">
                Lihat Riwayat Audit
              </Link>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
