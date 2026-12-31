import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import { WrCreateForm } from "../wr-client";

function toOptions(result: Awaited<ReturnType<typeof lookupMasterData>>) {
  if (!result.ok) return [];
  return result.data.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
  }));
}

type NewWrPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function NewWrPage({ searchParams }: NewWrPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "wr:create")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuat Work Request."
      />
    );
  }

  const raw = await searchParams;
  const assetParam = Array.isArray(raw.asset) ? raw.asset[0] : raw.asset;

  const buildingsResult = await lookupMasterData(auth, "buildings");
  const buildings = toOptions(buildingsResult);

  return (
    <main id="main-content" className="asset-page wr-page wrx-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/work-request">Work Request</Link> / <span aria-current="page">Buat Baru</span>
      </nav>
      <header className="wrx-page-head">
        <div>
          <span className="wrx-eyebrow">Work Request baru</span>
          <h1>Buat Work Request</h1>
          <p>Laporkan masalah atau permintaan layanan engineering.</p>
        </div>
        <div className="wrx-head-actions">
          <Link href="/work-request" className="secondary-button">
            Kembali ke Daftar
          </Link>
        </div>
      </header>

      <WrCreateForm buildings={buildings} initialAssetCode={assetParam?.trim() || undefined} />
    </main>
  );
}
