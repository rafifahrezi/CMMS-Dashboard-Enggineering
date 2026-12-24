import Link from "next/link";
import QRCode from "qrcode";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { buildAssetQrUrl } from "@/lib/assets/rules";
import { getAssetLabels } from "@/lib/assets/service";
import { PrintButton } from "@/app/assets/asset-client";

function decodeRaw(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ?? "";
}

export default async function AssetLabelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "asset.label")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk mencetak label QR aset."
      />
    );
  }

  const raw = await searchParams;
  const appUrl = process.env.APP_URL;
  if (!appUrl || !appUrl.trim()) {
    throw new Error("APP_URL wajib diisi untuk membuat QR label aset.");
  }

  const codesRaw = decodeRaw(raw.codes);
  const codes = Array.from(
    new Set(
      codesRaw
        .split(",")
        .map((code) => code.trim())
        .filter((code) => code.length > 0),
    ),
  );
  const tooMany = codes.length > 100;

  let labels: { id: number; assetCode: string; assetName: string }[] = [];
  let skipped = 0;
  let error: string | null = null;
  if (!tooMany && codes.length > 0) {
    const result = await getAssetLabels(auth, codes);
    if (!result.ok) {
      error = result.message ?? result.code;
    } else {
      labels = result.data.labels;
      skipped = result.data.skipped;
    }
  }

  const withQr = await Promise.all(
    labels.map(async (label) => ({
      ...label,
      qrUrl: buildAssetQrUrl(label.assetCode, appUrl),
      svg: await QRCode.toString(buildAssetQrUrl(label.assetCode, appUrl), {
        type: "svg",
        errorCorrectionLevel: "M",
        margin: 1,
        width: 180,
      }),
    })),
  );

  return (
    <main id="main-content" className="asset-page labels-page">
      <div className="page-heading no-print">
        <div>
          <h1>Cetak Label QR Aset</h1>
          <p>
            Masukkan kode aset dipisahkan koma (maksimum 100 kode). Kode di luar
            scope akses akan dilewati.
          </p>
        </div>
        <div className="detail-actions">
          <Link href="/assets" className="secondary-button">
            Kembali
          </Link>
          {withQr.length > 0 && <PrintButton />}
        </div>
      </div>

      <section className="asset-panel no-print">
        <form className="labels-form" action="/assets/labels" method="get">
          <div className="form-field">
            <label htmlFor="label-codes">Kode aset</label>
            <input
              id="label-codes"
              name="codes"
              type="text"
              defaultValue={codes.join(",")}
              placeholder="25038,25039,AC-01"
              autoComplete="off"
              spellCheck={false}
            />
            <small>Parameter URL juga dapat dipakai: ?codes=A,B,C</small>
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button">
              Tampilkan Label
            </button>
          </div>
        </form>
      </section>

      {tooMany && (
        <div className="alert alert-error no-print" role="alert">
          Maksimum 100 kode per cetakan. Pecah menjadi beberapa cetakan.
        </div>
      )}
      {error && (
        <div className="alert alert-error no-print" role="alert">
          {error}
        </div>
      )}
      {!tooMany && codes.length > 0 && (
        <div className="alert alert-info no-print" role="status">
          {labels.length} label ditampilkan
          {skipped > 0 ? `, ${skipped} kode dilewati (tidak ditemukan / di luar scope).` : "."}
        </div>
      )}

      {withQr.length > 0 && (
        <section className="label-grid" aria-label="Label QR aset">
          {withQr.map((label) => (
            <article key={label.id} className="asset-label">
              <div
                className="asset-label-qr"
                aria-label={`QR untuk ${label.assetCode}`}
                dangerouslySetInnerHTML={{ __html: label.svg }}
              />
              <strong className="asset-label-code">{label.assetCode}</strong>
              <span className="asset-label-name">{label.assetName}</span>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
