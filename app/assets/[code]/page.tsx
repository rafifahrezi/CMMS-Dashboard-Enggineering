import "./assets-detail.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { ASSET_STATUS_META } from "@/lib/assets/status";
import { getAssetByCode, getAssetHistory } from "@/lib/assets/service";
import { AssetDetailActions } from "@/app/assets/asset-client";

const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });
const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

const ACTION_LABELS: Record<string, string> = {
  ASSET_CREATE: "Aset dibuat",
  ASSET_UPDATE: "Aset diubah",
  ASSET_STATUS: "Status diubah",
  ASSET_RETIRE_REQUEST: "Usulan pensiun dibuat",
  ASSET_RETIRE_REJECT: "Usulan pensiun ditolak",
  ASSET_RETIRE_CANCEL: "Usulan pensiun dibatalkan",
};

/* Map legacy status class -> token badge class */
const STATUS_TONE: Record<string, string> = {
  "status-active": "ad-status--active",
  "status-out-of-service": "ad-status--warning",
  "status-retired": "ad-status--neutral",
};

/* Status icon — status is conveyed by icon + text, never color alone (WCAG 1.4.1) */
function StatusIcon({ tone }: { tone: string }) {
  const common = {
    className: "ad-status-icon",
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    "aria-hidden": true as const,
  };
  if (tone === "ad-status--active") {
    return (
      <svg {...common}>
        <path d="M3.5 8.5l3 3 6-6.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (tone === "ad-status--warning") {
    return (
      <svg {...common}>
        <path d="M8 2.5l6 11H2l6-11z" strokeLinejoin="round" />
        <path d="M8 6.5v3.5" strokeLinecap="round" />
        <circle cx="8" cy="12" r="0.5" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (tone === "ad-status--danger") {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6" />
        <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" strokeLinecap="round" />
      </svg>
    );
  }
  // neutral (retired)
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6" />
      <path d="M5 8h6" strokeLinecap="round" />
    </svg>
  );
}

function decodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function Field({
  label,
  value,
  mono = false,
  muted = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="ad-field">
      <span className="ad-field-label">{label}</span>
      <span
        className={[
          "ad-field-value",
          mono ? "ad-field-value--mono" : "",
          muted ? "ad-field-value--muted" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {value}
      </span>
    </div>
  );
}

export default async function AssetDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "asset.read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk melihat detail aset."
      />
    );
  }

  const { code } = await params;
  const raw = await searchParams;
  const assetResult = await getAssetByCode(auth, decodeCode(code));
  if (!assetResult.ok) {
    if (assetResult.code === "NOT_FOUND") notFound();
    return <AccessDenied message={assetResult.message} />;
  }
  const asset = assetResult.data;
  const detailHref = `/assets/${encodeURIComponent(asset.assetCode)}`;
  const canHistory = hasPermission(auth, "asset.history");
  const activeTab =
    firstParam(raw.tab) === "history" && canHistory ? "history" : "info";
  const historyPageRaw = Number.parseInt(firstParam(raw.page) ?? "1", 10);
  const historyPage =
    Number.isInteger(historyPageRaw) && historyPageRaw > 0 ? historyPageRaw : 1;

  const historyResult =
    activeTab === "history"
      ? await getAssetHistory(auth, asset.assetCode, { page: historyPage })
      : null;

  const status =
    ASSET_STATUS_META[asset.status as keyof typeof ASSET_STATUS_META] ?? {
      label: asset.status,
      className: "status-retired",
    };
  const statusTone =
    (status.className && STATUS_TONE[status.className]) || "ad-status--neutral";

  const canWrite = hasPermission(auth, "asset.write");
  const canLabel = hasPermission(auth, "asset.label");

  return (
    <main id="main-content" className="asset-detail-scope ad-page">
      {/* ---------- Breadcrumb ---------- */}
      <nav className="ad-breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link>
        <span className="ad-breadcrumb-sep" aria-hidden="true">/</span>
        <Link href="/assets">Asset Management</Link>
        <span className="ad-breadcrumb-sep" aria-hidden="true">/</span>
        <span aria-current="page">{asset.assetCode}</span>
      </nav>

      {/* ---------- Header ---------- */}
      <header className="ad-header">
        <div className="ad-title-block">
          <div className="ad-title-row">
            <h1 className="ad-title">{asset.assetName}</h1>
            <span className={`ad-status ${statusTone}`}>
              <StatusIcon tone={statusTone} />
              {status.label}
            </span>
          </div>
          <div className="ad-meta">
            <span className="ad-meta-code">{asset.assetCode}</span>
            {asset.noAsset && (
              <>
                <span className="ad-meta-sep" aria-hidden="true">•</span>
                <span>No. Aset: {asset.noAsset}</span>
              </>
            )}
          </div>
        </div>

        <div className="ad-actions">
          <Link href="/assets" className="ad-btn ad-btn-secondary">
            ← Kembali
          </Link>
          {canLabel && (
            <Link
              href={`/assets/labels?codes=${encodeURIComponent(asset.assetCode)}`}
              className="ad-btn ad-btn-secondary"
            >
              QR Label
            </Link>
          )}
          {canWrite && asset.status !== "RETIRED" && (
            <Link href={`${detailHref}/edit`} className="ad-btn ad-btn-primary">
              Ubah Aset
            </Link>
          )}
        </div>
      </header>

      {/* ---------- Actions (status transitions etc.) ---------- */}
      <AssetDetailActions
        asset={asset}
        canOos={hasPermission(auth, "asset.oos")}
        canRetire={hasPermission(auth, "asset.retire")}
        canRetireRequest={hasPermission(auth, "asset.retire_request")}
        currentUserId={auth.userId}
      />

      {/* ---------- Tabs ---------- */}
      <nav className="ad-tabs" aria-label="Tab detail aset">
        <Link
          href={detailHref}
          className="ad-tab"
          aria-current={activeTab === "info" ? "page" : undefined}
        >
          Info
        </Link>
        {canHistory && (
          <Link
            href={`${detailHref}?tab=history`}
            className="ad-tab"
            aria-current={activeTab === "history" ? "page" : undefined}
          >
            Riwayat
          </Link>
        )}
      </nav>

      {/* ---------- Info tab ---------- */}
      {activeTab === "info" ? (
        <>
          {asset.status === "RETIRED" && (
            <div className="ad-banner ad-banner-neutral" role="status">
              <svg
                className="ad-banner-icon"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                aria-hidden="true"
              >
                <circle cx="8" cy="8" r="6" />
                <path d="M8 5v3.5M8 11h.01" strokeLinecap="round" />
              </svg>
              <div>
                <p className="ad-banner-title">Aset sudah retired</p>
                <p className="ad-banner-copy">
                  {asset.retiredAt
                    ? `Dipensiunkan pada ${dateTimeFormat.format(new Date(asset.retiredAt))}.`
                    : "Aset ini tidak dapat diubah atau diaktifkan kembali."}
                </p>
              </div>
            </div>
          )}

          {/* Basic + Location — 12-col grid, 6/6 on desktop */}
          <div className="ad-grid">
            <section className="ad-col-6 ad-card">
              <div className="ad-card-header">
                <h2 className="ad-card-title">Informasi Dasar</h2>
              </div>
              <div className="ad-card-body">
                <div className="ad-fields">
                  <Field label="Nama Aset" value={asset.assetName} />
                  <Field label="Kode Aset" value={asset.assetCode} mono />
                  <Field label="No. Aset" value={asset.noAsset || "—"} muted={!asset.noAsset} />
                  <Field label="Kategori" value={asset.category.categoryName} />
                  <Field
                    label="Tipe Equipment"
                    value={asset.equipmentType.equipmentTypeName}
                  />
                  <Field
                    label="Equipment Family"
                    value={asset.equipmentType.equipmentFamily || "—"}
                    muted={!asset.equipmentType.equipmentFamily}
                  />
                  <Field label="Divisi" value={asset.division.divisionName} />
                  <Field label="Status" value={status.label} />
                </div>
              </div>
            </section>

            <section className="ad-col-6 ad-card">
              <div className="ad-card-header">
                <h2 className="ad-card-title">Lokasi</h2>
              </div>
              <div className="ad-card-body">
                <div className="ad-fields">
                  <Field label="Gedung" value={asset.building.buildingName} />
                  <Field label="Lantai" value={asset.floor.floorName} />
                  <Field
                    label="Ruang"
                    value={asset.room?.roomName || "—"}
                    muted={!asset.room?.roomName}
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Technical — full width, 4 cols on desktop */}
          <section className="ad-card">
            <div className="ad-card-header">
              <div>
                <h2 className="ad-card-title">Informasi Teknis</h2>
                <p className="ad-card-subtitle">Spesifikasi teknis equipment</p>
              </div>
            </div>
            <div className="ad-card-body">
              <div className="ad-fields ad-fields--4">
                <Field
                  label="Manufacturer"
                  value={asset.manufacturer || "—"}
                  muted={!asset.manufacturer}
                />
                <Field
                  label="Model"
                  value={asset.model || "—"}
                  muted={!asset.model}
                />
                <Field
                  label="Serial Number"
                  value={asset.serialNumber || "—"}
                  mono
                  muted={!asset.serialNumber}
                />
                <Field
                  label="Tanggal Instalasi"
                  value={
                    asset.installationDate
                      ? dateFormat.format(new Date(asset.installationDate))
                      : "—"
                  }
                  muted={!asset.installationDate}
                />
              </div>
            </div>
          </section>

          {/* Description */}
          {asset.description && (
            <section className="ad-card">
              <div className="ad-card-header">
                <h2 className="ad-card-title">Deskripsi</h2>
              </div>
              <div className="ad-card-body">
                <p className="ad-description">{asset.description}</p>
              </div>
            </section>
          )}

          {/* Audit notes */}
          {(asset.createdBy || asset.updatedBy) && (
            <section className="ad-card">
              <div className="ad-card-header">
                <h2 className="ad-card-title">Catatan Data</h2>
              </div>
              <div className="ad-card-body">
                <div className="ad-fields ad-fields--4">
                  {asset.createdBy && (
                    <Field label="Dibuat Oleh" value={asset.createdBy.name} />
                  )}
                  {asset.updatedBy && (
                    <Field label="Diubah Oleh" value={asset.updatedBy.name} />
                  )}
                  <Field
                    label="Dibuat"
                    value={dateTimeFormat.format(new Date(asset.createdAt))}
                  />
                  <Field
                    label="Diperbarui"
                    value={dateTimeFormat.format(new Date(asset.updatedAt))}
                  />
                </div>
              </div>
            </section>
          )}
        </>
      ) : (
        /* ---------- History tab ---------- */
        <section className="ad-panel">
          <div className="ad-card-header">
            <div>
              <h2 className="ad-card-title">Riwayat Aset</h2>
              <p className="ad-card-subtitle">Jejak audit perubahan aset</p>
            </div>
          </div>

          {!historyResult || !historyResult.ok ? (
            <div style={{ padding: "1rem" }}>
              <div className="ad-alert ad-alert-danger" role="alert">
                Gagal memuat riwayat aset.
              </div>
            </div>
          ) : historyResult.data.rows.length === 0 ? (
            <div className="ad-empty">
              <strong className="ad-empty-title">Belum ada riwayat</strong>
              <p className="ad-empty-copy">
                Perubahan pada aset ini akan tercatat di sini.
              </p>
            </div>
          ) : (
            <>
              <ol className="ad-history">
                {historyResult.data.rows.map((item) => (
                  <li key={item.id} className="ad-history-item">
                    <div className="ad-history-head">
                      <span className="ad-history-action">
                        {ACTION_LABELS[item.action] ?? item.action}
                      </span>
                      <span className="ad-history-time">
                        {dateTimeFormat.format(new Date(item.createdAt))}
                      </span>
                    </div>
                    <p className="ad-history-meta">
                      Oleh: <strong>{item.actorName ?? "Sistem"}</strong>
                      {item.reason ? (
                        <>
                          {" • "}Alasan: <strong>{item.reason}</strong>
                        </>
                      ) : null}
                    </p>
                    {(item.before != null || item.after != null) && (
                      <details className="ad-history-details">
                        <summary>Lihat perubahan</summary>
                        <div className="ad-history-values">
                          {item.before != null && (
                            <div>
                              <span>Sebelum</span>
                              <pre>{JSON.stringify(item.before, null, 2)}</pre>
                            </div>
                          )}
                          {item.after != null && (
                            <div>
                              <span>Sesudah</span>
                              <pre>{JSON.stringify(item.after, null, 2)}</pre>
                            </div>
                          )}
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ol>

              {historyResult.data.total >
                historyResult.data.page * historyResult.data.pageSize && (
                  <nav className="ad-pagination" aria-label="Paginasi riwayat">
                    {historyResult.data.page > 1 ? (
                      <Link
                        href={`${detailHref}?tab=history&page=${historyResult.data.page - 1}`}
                        rel="prev"
                        className="ad-pagination-link"
                      >
                        ← Sebelumnya
                      </Link>
                    ) : (
                      <span className="ad-pagination-info" aria-disabled="true" />
                    )}
                    <span className="ad-pagination-info">
                      Halaman <strong>{historyResult.data.page}</strong>
                    </span>
                    <Link
                      href={`${detailHref}?tab=history&page=${historyResult.data.page + 1}`}
                      rel="next"
                      className="ad-pagination-link"
                    >
                      Berikutnya →
                    </Link>
                  </nav>
                )}
            </>
          )}
        </section>
      )}
    </main>
  );
}