import "./assets-edit.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import { getAssetByCode } from "@/lib/assets/service";
import {
  AssetForm,
  type LookupOption,
} from "@/app/assets/asset-client";

function decodeCode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function toOptions(
  result: Awaited<ReturnType<typeof lookupMasterData>>,
): LookupOption[] {
  if (!result.ok) return [];
  return result.data.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
  }));
}

export default async function EditAssetPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "asset.write")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk mengubah aset."
      />
    );
  }

  const { code } = await params;
  const result = await getAssetByCode(auth, decodeCode(code));
  if (!result.ok) {
    if (result.code === "NOT_FOUND") notFound();
    return <AccessDenied message={result.message} />;
  }
  const asset = result.data;
  const detailHref = `/assets/${encodeURIComponent(asset.assetCode)}`;

  /* ---------- Blocked: RETIRED asset ---------- */
  if (asset.status === "RETIRED") {
    return (
      <main id="main-content" className="asset-edit-scope ae-page">
        <nav className="ae-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Dashboard</Link>
          <span className="ae-breadcrumb-sep" aria-hidden="true">/</span>
          <Link href="/assets">Asset Management</Link>
          <span className="ae-breadcrumb-sep" aria-hidden="true">/</span>
          <Link href={detailHref}>{asset.assetCode}</Link>
          <span className="ae-breadcrumb-sep" aria-hidden="true">/</span>
          <span aria-current="page">Ubah</span>
        </nav>

        <header className="ae-header">
          <div className="ae-title-block">
            <h1 className="ae-title">Aset tidak dapat diubah</h1>
            <div className="ae-meta">
              <span className="ae-meta-code">{asset.assetCode}</span>
              <span className="ae-meta-sep" aria-hidden="true">•</span>
              <span>{asset.assetName}</span>
            </div>
          </div>
          <div className="ae-actions">
            <Link href={detailHref} className="ae-btn ae-btn-secondary">
              ← Kembali ke Detail
            </Link>
          </div>
        </header>

        <div className="ae-banner ae-banner-neutral" role="alert">
          <svg
            className="ae-banner-icon"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="6" />
            <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" strokeLinecap="round" />
          </svg>
          <div>
            <p className="ae-banner-title">Aset berstatus RETIRED</p>
            <p className="ae-banner-copy">
              Aset retired bersifat baca saja dan tidak dapat diubah atau
              diaktifkan kembali.
            </p>
          </div>
        </div>

        <section className="ae-panel">
          <div className="ae-empty">
            <div className="ae-empty-icon" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
              >
                <rect x="4" y="10" width="16" height="10" rx="2" />
                <path d="M8 10V7a4 4 0 018 0v3" strokeLinecap="round" />
              </svg>
            </div>
            <strong className="ae-empty-title">
              {asset.assetCode} — {asset.assetName}
            </strong>
            <p className="ae-empty-copy">
              Aset retired tidak dapat diubah atau diaktifkan kembali. Kamu
              masih dapat melihat seluruh riwayat dan detailnya.
            </p>
            <div className="ae-empty-actions">
              <Link href={detailHref} className="ae-btn ae-btn-secondary">
                Lihat Detail Aset
              </Link>
              <Link href="/assets" className="ae-btn ae-btn-secondary">
                Kembali ke Daftar
              </Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  /* ---------- Editable ---------- */
  const [
    buildings,
    floors,
    rooms,
    categories,
    equipmentTypes,
    divisions,
  ] = await Promise.all([
    lookupMasterData(auth, "buildings", { includeId: asset.buildingId }),
    lookupMasterData(auth, "floors", {
      parentId: asset.buildingId,
      includeId: asset.floorId,
    }),
    asset.roomId
      ? lookupMasterData(auth, "rooms", {
        parentId: asset.floorId,
        includeId: asset.roomId,
      })
      : Promise.resolve({ ok: true as const, data: [] }),
    lookupMasterData(auth, "asset-categories", {
      includeId: asset.categoryId,
    }),
    lookupMasterData(auth, "equipment-types", {
      includeId: asset.equipmentTypeId,
    }),
    lookupMasterData(auth, "divisions", { includeId: asset.divisionId }),
  ]);

  return (
    <main id="main-content" className="asset-edit-scope ae-page">
      {/* ---------- Breadcrumb ---------- */}
      <nav className="ae-breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link>
        <span className="ae-breadcrumb-sep" aria-hidden="true">/</span>
        <Link href="/assets">Asset Management</Link>
        <span className="ae-breadcrumb-sep" aria-hidden="true">/</span>
        <Link href={detailHref}>{asset.assetCode}</Link>
        <span className="ae-breadcrumb-sep" aria-hidden="true">/</span>
        <span aria-current="page">Ubah</span>
      </nav>

      {/* ---------- Header ---------- */}
      <header className="ae-header">
        <div className="ae-title-block">
          <h1 className="ae-title">Ubah Aset</h1>
          <div className="ae-meta">
            <span className="ae-meta-code">{asset.assetCode}</span>
            <span className="ae-meta-sep" aria-hidden="true">•</span>
            <span>{asset.assetName}</span>
          </div>
        </div>
        <div className="ae-actions">
          <Link href={detailHref} className="ae-btn ae-btn-secondary">
            ← Kembali
          </Link>
        </div>
      </header>

      {/* ---------- Form ---------- */}
      <div className="ae-form-slot">
        <AssetForm
          mode="edit"
          asset={asset}
          buildings={toOptions(buildings)}
          floors={toOptions(floors)}
          rooms={toOptions(rooms)}
          categories={toOptions(categories)}
          equipmentTypes={toOptions(equipmentTypes)}
          divisions={toOptions(divisions)}
          canRelocateBuilding={hasPermission(
            auth,
            "asset.relocate_building",
          )}
        />
      </div>
    </main>
  );
}