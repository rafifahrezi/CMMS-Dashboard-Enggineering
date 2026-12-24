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
  const activeTab = firstParam(raw.tab) === "history" && canHistory ? "history" : "info";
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
  const canWrite = hasPermission(auth, "asset.write");
  const canLabel = hasPermission(auth, "asset.label");

  return (
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> / <Link href="/assets">Asset Management</Link>{" "}
        / <span aria-current="page">{asset.assetCode}</span>
      </nav>

      <div className="asset-detail-header">
        <div className="detail-title-row">
          <div>
            <h1>{asset.assetName}</h1>
            <p>
              Kode Aset: <strong className="mono">{asset.assetCode}</strong>
              {asset.noAsset ? ` | No. Aset: ${asset.noAsset}` : ""}
            </p>
          </div>
          <span className={`status-badge ${status.className}`}>
            {status.label}
          </span>
        </div>
        <div className="detail-actions">
          <Link href="/assets" className="secondary-button">
            Kembali
          </Link>
          {canLabel && (
            <Link
              href={`/assets/labels?codes=${encodeURIComponent(asset.assetCode)}`}
              className="secondary-button"
            >
              QR Label
            </Link>
          )}
          {canWrite && asset.status !== "RETIRED" && (
            <Link href={`${detailHref}/edit`} className="primary-button">
              Ubah Aset
            </Link>
          )}
        </div>
      </div>

      <AssetDetailActions
        asset={asset}
        canOos={hasPermission(auth, "asset.oos")}
        canRetire={hasPermission(auth, "asset.retire")}
        canRetireRequest={hasPermission(auth, "asset.retire_request")}
        currentUserId={auth.userId}
      />

      <nav className="maintenance-tabs" aria-label="Tab detail aset">
        <Link
          href={detailHref}
          className={`maintenance-tab ${activeTab === "info" ? "active" : ""}`}
          aria-current={activeTab === "info" ? "page" : undefined}
        >
          Info
        </Link>
        {canHistory && (
          <Link
            href={`${detailHref}?tab=history`}
            className={`maintenance-tab ${activeTab === "history" ? "active" : ""}`}
            aria-current={activeTab === "history" ? "page" : undefined}
          >
            Riwayat
          </Link>
        )}
      </nav>

      {activeTab === "info" ? (
        <>
          {asset.status === "RETIRED" && (
            <div className="asset-banner asset-banner-neutral" role="status">
              <div>
                <strong>Aset sudah retired</strong>
                <p>
                  {asset.retiredAt
                    ? `Dipensiunkan pada ${dateTimeFormat.format(new Date(asset.retiredAt))}.`
                    : "Aset ini tidak dapat diubah atau diaktifkan kembali."}
                </p>
              </div>
            </div>
          )}

          <section className="detail-grid">
            <div className="asset-panel detail-card">
              <div className="detail-card-header">
                <h2>Informasi Dasar</h2>
              </div>
              <div className="detail-fields">
                <div>
                  <span>Nama Aset</span>
                  <strong>{asset.assetName}</strong>
                </div>
                <div>
                  <span>Kode Aset</span>
                  <strong className="mono">{asset.assetCode}</strong>
                </div>
                <div>
                  <span>No. Aset</span>
                  <strong>{asset.noAsset || "-"}</strong>
                </div>
                <div>
                  <span>Kategori</span>
                  <strong>{asset.category.categoryName}</strong>
                </div>
                <div>
                  <span>Tipe Equipment</span>
                  <strong>{asset.equipmentType.equipmentTypeName}</strong>
                </div>
                <div>
                  <span>Equipment Family</span>
                  <strong>{asset.equipmentType.equipmentFamily || "-"}</strong>
                </div>
                <div>
                  <span>Divisi</span>
                  <strong>{asset.division.divisionName}</strong>
                </div>
                <div>
                  <span>Status</span>
                  <strong>{status.label}</strong>
                </div>
              </div>
            </div>

            <div className="asset-panel detail-card">
              <div className="detail-card-header">
                <h2>Lokasi</h2>
              </div>
              <div className="detail-fields">
                <div>
                  <span>Gedung</span>
                  <strong>{asset.building.buildingName}</strong>
                </div>
                <div>
                  <span>Lantai</span>
                  <strong>{asset.floor.floorName}</strong>
                </div>
                <div>
                  <span>Ruang</span>
                  <strong>{asset.room?.roomName || "-"}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className="asset-panel detail-card">
            <div className="detail-card-header">
              <div>
                <h2>Informasi Teknis</h2>
                <p>Spesifikasi teknis equipment</p>
              </div>
            </div>
            <div className="detail-fields technical-fields">
              <div>
                <span>Manufacturer</span>
                <strong>{asset.manufacturer || "-"}</strong>
              </div>
              <div>
                <span>Model</span>
                <strong>{asset.model || "-"}</strong>
              </div>
              <div>
                <span>Serial Number</span>
                <strong className="mono">{asset.serialNumber || "-"}</strong>
              </div>
              <div>
                <span>Tanggal Instalasi</span>
                <strong>
                  {asset.installationDate
                    ? dateFormat.format(new Date(asset.installationDate))
                    : "-"}
                </strong>
              </div>
            </div>
          </section>

          {asset.description && (
            <section className="asset-panel detail-card">
              <div className="detail-card-header">
                <h2>Deskripsi</h2>
              </div>
              <p className="detail-description">{asset.description}</p>
            </section>
          )}

          {(asset.createdBy || asset.updatedBy) && (
            <section className="asset-panel detail-card">
              <div className="detail-card-header">
                <h2>Catatan Data</h2>
              </div>
              <div className="detail-fields technical-fields">
                {asset.createdBy && (
                  <div>
                    <span>Dibuat Oleh</span>
                    <strong>{asset.createdBy.name}</strong>
                  </div>
                )}
                {asset.updatedBy && (
                  <div>
                    <span>Diubah Oleh</span>
                    <strong>{asset.updatedBy.name}</strong>
                  </div>
                )}
                <div>
                  <span>Dibuat</span>
                  <strong>{dateTimeFormat.format(new Date(asset.createdAt))}</strong>
                </div>
                <div>
                  <span>Diperbarui</span>
                  <strong>{dateTimeFormat.format(new Date(asset.updatedAt))}</strong>
                </div>
              </div>
            </section>
          )}
        </>
      ) : (
        <section className="asset-panel detail-card">
          <div className="detail-card-header">
            <div>
              <h2>Riwayat Aset</h2>
              <p>Jejak audit perubahan aset</p>
            </div>
          </div>
          {!historyResult || !historyResult.ok ? (
            <div className="alert alert-error" role="alert">
              Gagal memuat riwayat aset.
            </div>
          ) : historyResult.data.rows.length === 0 ? (
            <div className="empty-state">
              <strong>Belum ada riwayat</strong>
              <p>Perubahan pada aset ini akan tercatat di sini.</p>
            </div>
          ) : (
            <>
              <ol className="asset-history-list">
                {historyResult.data.rows.map((item) => (
                  <li key={item.id} className="asset-history-item">
                    <div className="asset-history-head">
                      <strong>{ACTION_LABELS[item.action] ?? item.action}</strong>
                      <span>{dateTimeFormat.format(new Date(item.createdAt))}</span>
                    </div>
                    <p>
                      Oleh: {item.actorName ?? "Sistem"}
                      {item.reason ? ` | Alasan: ${item.reason}` : ""}
                    </p>
                    {(item.before != null || item.after != null) && (
                      <details className="asset-history-details">
                        <summary>Lihat perubahan</summary>
                        <div className="asset-history-values">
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
                <nav className="pagination" aria-label="Paginasi riwayat">
                  {historyResult.data.page > 1 && (
                    <Link
                      href={`${detailHref}?tab=history&page=${historyResult.data.page - 1}`}
                      rel="prev"
                    >
                      Sebelumnya
                    </Link>
                  )}
                  <span>Halaman {historyResult.data.page}</span>
                  <Link
                    href={`${detailHref}?tab=history&page=${historyResult.data.page + 1}`}
                    rel="next"
                  >
                    Berikutnya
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
