import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import {
  AssetForm,
  type LookupOption,
} from "@/app/assets/asset-client";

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

export default async function NewAssetPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "asset.write")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk menambah aset."
      />
    );
  }

  const [buildings, categories, equipmentTypes, divisions] = await Promise.all([
    lookupMasterData(auth, "buildings"),
    lookupMasterData(auth, "asset-categories"),
    lookupMasterData(auth, "equipment-types"),
    lookupMasterData(auth, "divisions"),
  ]);

  return (
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> / <Link href="/assets">Asset Management</Link>{" "}
        / <span aria-current="page">Tambah Aset</span>
      </nav>
      <div className="page-heading">
        <div>
          <h1>Tambah Aset</h1>
          <p>Lengkapi data aset dan lokasi. Status awal selalu ACTIVE.</p>
        </div>
        <Link href="/assets" className="secondary-button">
          Kembali
        </Link>
      </div>

      <AssetForm
        mode="create"
        buildings={toOptions(buildings)}
        floors={[]}
        rooms={[]}
        categories={toOptions(categories)}
        equipmentTypes={toOptions(equipmentTypes)}
        divisions={toOptions(divisions)}
        canRelocateBuilding
      />
    </main>
  );
}
