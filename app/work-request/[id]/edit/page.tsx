import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import { getWr } from "@/lib/work-requests/service";
import { WrEditForm } from "../../wr-client";

type WrEditPageProps = {
  params: Promise<{ id: string }>;
};

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function toOptions(
  result: Awaited<ReturnType<typeof lookupMasterData>>,
): { id: number; code: string | null; name: string; parentId?: number | null }[] {
  if (!result.ok) return [];
  return result.data.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    parentId: row.parentId,
  }));
}

export default async function WrEditPage({ params }: WrEditPageProps) {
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
  const isCorrector = hasPermission(auth, "wr:correct");
  const isOwnUpdater = hasPermission(auth, "wr:update-own") && wr.status === "NEW";

  if (!isCorrector && !isOwnUpdater) {
    return (
      <AccessDenied
        title="Tidak dapat mengubah Work Request"
        message={
          isCorrector
            ? "Work Request tidak dapat dikoreksi (status terkunci)."
            : "Hanya pembuat yang dapat mengubah Work Request saat berstatus NEW."
        }
      />
    );
  }

  const buildingsResult = await lookupMasterData(auth, "buildings");
  const buildings = toOptions(buildingsResult);

  return (
    <main id="main-content" className="asset-page wr-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/work-request">Work Request</Link> /{" "}
        <Link href={`/work-request/${wr.id}`}>{wr.wrNumber}</Link> /{" "}
        <span aria-current="page">{isCorrector ? "Koreksi" : "Ubah"}</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>{isCorrector ? "Koreksi" : "Ubah"} Work Request</h1>
          <p>{wr.wrNumber} — {wr.building.name}, {wr.floor.name}</p>
        </div>
        <Link href={`/work-request/${wr.id}`} className="secondary-button">
          Batal
        </Link>
      </div>

      <WrEditForm wr={wr} buildings={buildings} canCorrect={isCorrector} />
    </main>
  );
}