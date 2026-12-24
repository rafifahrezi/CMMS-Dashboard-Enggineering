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

  if (asset.status === "RETIRED") {
    return (
      <main id="main-content" className="asset-page">
        <div className="page-heading">
          <div>
            <h1>Aset tidak dapat diubah</h1>
            <p>Aset dengan status RETIRED bersifat baca saja.</p>
          </div>
          <Link href={detailHref} className="secondary-button">
            Kembali ke Detail
          </Link>
        </div>
        <section className="asset-panel">
          <div className="empty-state" role="alert">
            <strong>{asset.assetCode} - {asset.assetName}</strong>
            <p>Aset retired tidak dapat diubah atau diaktifkan kembali.</p>
            <Link href={detailHref} className="secondary-button">
              Lihat Detail Aset
            </Link>
          </div>
        </section>
      </main>
    );
  }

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
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> / <Link href="/assets">Asset Management</Link>{" "}
        / <Link href={detailHref}>{asset.assetCode}</Link> /{" "}
        <span aria-current="page">Ubah</span>
      </nav>
      <div className="page-heading">
        <div>
          <h1>Ubah Aset</h1>
          <p>
            {asset.assetCode} - {asset.assetName}
          </p>
        </div>
        <Link href={detailHref} className="secondary-button">
          Kembali
        </Link>
      </div>

      <AssetForm
        mode="edit"
        asset={asset}
        buildings={toOptions(buildings)}
        floors={toOptions(floors)}
        rooms={toOptions(rooms)}
        categories={toOptions(categories)}
        equipmentTypes={toOptions(equipmentTypes)}
        divisions={toOptions(divisions)}
        canRelocateBuilding={hasPermission(auth, "asset.relocate_building")}
      />
    </main>
  );
}
