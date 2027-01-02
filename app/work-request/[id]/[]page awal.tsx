import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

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

/** Warna titk timeline menurut kategori aksi (default: netral). */
const TIMELINE_TONE: Record<string, string> = {
  WR_APPROVE: "wrx-tone-positive",
  WR_REJECT: "wrx-tone-negative",
  WR_CONVERT: "wrx-tone-info",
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

function formatDateTime(value: string | Date): string {
  return `${dateFormatter.format(new Date(value))} WIB`;
}

function isoDateTime(value: string | Date): string {
  return new Date(value).toISOString();
}

/* ————————————————————— Komponen presentasi kecil ————————————————————— */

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

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="detail-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="wrx-meta-item">
      <dt className="wrx-meta-label">{label}</dt>
      <dd className="wrx-meta-value">{children}</dd>
    </div>
  );
}

type PanelProps = {
  id: string;
  eyebrow: string;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
};

function Panel({ id, eyebrow, title, children, actions, className }: PanelProps) {
  return (
    <section
      className={["wrx-panel", className].filter(Boolean).join(" ")}
      aria-labelledby={id}
    >
      <div className="wrx-panel-head">
        <div>
          <span className="wrx-eyebrow">{eyebrow}</span>
          <h2 id={id}>{title}</h2>
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

/* ————————————————————————————— Halaman ————————————————————————————— */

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
  const canApprove =
    canTriage &&
    wr.status === "NEW" &&
    (auth.role === "ADMIN" || wr.requesterId !== auth.userId);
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
        <ol className="wrx-crumbs" role="list">
          <li>
            <Link href="/work-request">Work Request</Link>
          </li>
          <li>
            <span className="wrx-crumb-current" aria-current="page">
              {wr.wrNumber}
            </span>
          </li>
        </ol>
      </nav>

      {/* ————— Header ringkasan: status, prioritas, WO terhubung ————— */}
      <header className="wrx-detail-head">
        <div className="wrx-detail-head-main">
          <div className="wrx-detail-title-row">
            <h1 className="wrx-num wrx-detail-title">
              <span className="sr-only">Work Request </span>
              {wr.wrNumber}
            </h1>
            <StatusPill status={wr.status} />
          </div>
          <p className="wrx-detail-desc">{wr.description}</p>
          <dl className="wrx-meta-strip">
            <MetaItem label="Prioritas diajukan">
              <PriorityBadge priority={requestedPriority} />
            </MetaItem>
            <MetaItem label="Prioritas tervalidasi">
              {validatedPriority ? (
                <PriorityBadge priority={validatedPriority} />
              ) : (
                <span className="wrx-muted">
                  {wr.status === "NEW" ? "Menunggu review" : "Tidak divalidasi"}
                </span>
              )}
            </MetaItem>
            <MetaItem label="Work Order">
              {wr.convertedWoId !== null ? (
                <Link href={`/work-order/${wr.convertedWoId}`} className="wrx-linked wrx-num">
                  WO #{wr.convertedWoId}
                </Link>
              ) : (
                <span className="wrx-muted">Belum terhubung</span>
              )}
            </MetaItem>
          </dl>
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
        {/* ————— Kolom utama ————— */}
        <div className="wrx-detail-main">
          <Panel id="requester-heading" eyebrow="Laporan asli" title="Original Requester Input">
            <dl className="detail-list wrx-detail-list">
              <DetailRow label="Pelapor">{wr.requester.name}</DetailRow>
              <DetailRow label="Diajukan">
                <time className="wrx-num" dateTime={isoDateTime(wr.createdAt)}>
                  {formatDateTime(wr.createdAt)}
                </time>
              </DetailRow>
              <DetailRow label="Diperbarui">
                <time className="wrx-num" dateTime={isoDateTime(wr.updatedAt)}>
                  {formatDateTime(wr.updatedAt)}
                </time>
              </DetailRow>
              <DetailRow label="Lokasi">
                {wr.building.name}, {wr.floor.name}
                {wr.room ? `, ${wr.room.name}` : ""}
              </DetailRow>
              {wr.locationNote && (
                <DetailRow label="Catatan Lokasi">{wr.locationNote}</DetailRow>
              )}
              <DetailRow label="Aset Terkait">
                {wr.asset ? (
                  <Link
                    href={`/assets/${encodeURIComponent(wr.asset.code)}`}
                    className="asset-link"
                  >
                    {wr.asset.code} — {wr.asset.name}
                  </Link>
                ) : (
                  <span className="wrx-muted">Tidak terkait aset</span>
                )}
              </DetailRow>
              <DetailRow label="Prioritas diajukan">
                <PriorityBadge priority={requestedPriority} />
              </DetailRow>
              <DetailRow label="Lampiran">
                <span className="wrx-num">{wr.attachments.length} dari 5</span>
              </DetailRow>
            </dl>
          </Panel>

          <Panel id="resolution-heading" eyebrow="Tindak lanjut" title="Resolution / WO Integration">
            <div className="wrx-resolution-list">
              {wr.status === "CONVERTED" && wr.convertedWoId !== null && (
                <div className="wrx-resolution-item">
                  <strong>Work Request telah dikonversi</strong>
                  <p>
                    Work Order terkait:{" "}
                    <Link
                      href={`/work-order/${wr.convertedWoId}`}
                      className="wrx-linked wrx-num"
                    >
                      WO #{wr.convertedWoId}
                    </Link>
                    {convertedAt ? (
                      <>
                        {" · "}
                        <time className="wrx-num" dateTime={isoDateTime(convertedAt)}>
                          {formatDateTime(convertedAt)}
                        </time>
                      </>
                    ) : null}
                  </p>
                </div>
              )}
              {wr.mergedInto && (
                <div className="wrx-resolution-item">
                  <strong>Digabung ke Work Request lain</strong>
                  <p>
                    <Link
                      href={`/work-request/${wr.mergedInto.id}`}
                      className="wrx-linked wrx-num"
                    >
                      {wr.mergedInto.wrNumber}
                    </Link>{" "}
                    <span className="wrx-muted">({STATUS_LABELS[wr.mergedInto.status]})</span>
                  </p>
                </div>
              )}
              {wr.duplicates.length > 0 && (
                <div className="wrx-resolution-item">
                  <strong>Digabung ke Work Request ini</strong>
                  <ul className="wr-duplicate-list" role="list">
                    {wr.duplicates.map((dup) => (
                      <li key={dup.id}>
                        <Link href={`/work-request/${dup.id}`} className="wr-number wrx-num">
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
          </Panel>
        </div>

        {/* ————— Kolom samping: hasil review + aksi ————— */}
        <aside className="wrx-detail-side">
          <Panel id="review-heading" eyebrow="Validasi reviewer" title="Triage & Decision">
            <dl className="detail-list wrx-detail-list">
              <DetailRow label="Status">
                <StatusPill status={wr.status} />
              </DetailRow>
              <DetailRow label="Prioritas tervalidasi">
                {validatedPriority ? (
                  <PriorityBadge priority={validatedPriority} />
                ) : (
                  <span className="wrx-muted">
                    {wr.status === "NEW" ? "Menunggu review" : "Tidak divalidasi"}
                  </span>
                )}
              </DetailRow>
              <DetailRow label="Reviewer">
                {triagedBy ? (
                  <>
                    {triagedBy.name}
                    {triagedAt ? (
                      <span className="wrx-num wrx-block-meta">
                        <time dateTime={isoDateTime(triagedAt)}>
                          {formatDateTime(triagedAt)}
                        </time>
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="wrx-muted">Belum ditriase</span>
                )}
              </DetailRow>
            </dl>
            {wr.decisionNote ? (
              <div
                className={`wrx-decision-note${
                  wr.status === "REJECTED" ? " wrx-decision-rejected" : ""
                }`}
              >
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
          </Panel>

          <Panel
            id="actions-heading"
            eyebrow="Aksi kontekstual"
            title="Tindakan"
            className="wrx-action-panel"
          >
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
          </Panel>
        </aside>

        {/* ————— Timeline audit (lebar penuh) ————— */}
        <Panel
          id="history-heading"
          eyebrow="Audit trail"
          title="Timeline & Riwayat Perubahan"
          className="wrx-timeline-panel"
          actions={
            canViewHistory ? (
              <Link
                href={`/api/work-requests/${wr.id}/history`}
                className="wrx-raw-link"
                target="_blank"
                rel="noopener noreferrer"
              >
                Lihat JSON
                <span className="sr-only"> (buka di tab baru)</span>
              </Link>
            ) : undefined
          }
        >
          {!canViewHistory ? (
            <p className="wrx-empty-inline">Anda tidak memiliki izin melihat riwayat audit.</p>
          ) : chronologicalHistory.length === 0 ? (
            <p className="wrx-empty-inline">Belum ada riwayat audit.</p>
          ) : (
            <>
              <ol className="wrx-timeline" role="list">
                {chronologicalHistory.map((row) => (
                  <li key={row.id}>
                    <span
                      className={["wrx-timeline-dot", TIMELINE_TONE[row.action]]
                        .filter(Boolean)
                        .join(" ")}
                      aria-hidden="true"
                    />
                    <div className="wrx-timeline-body">
                      <div className="wrx-timeline-top">
                        <strong>{ACTION_LABELS[row.action] ?? row.action}</strong>
                        <time className="wrx-num" dateTime={isoDateTime(row.createdAt)}>
                          {formatDateTime(row.createdAt)}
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
        </Panel>
      </div>
    </main>
  );
}
