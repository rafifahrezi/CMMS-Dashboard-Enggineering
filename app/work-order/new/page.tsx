import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { lookupMasterData } from "@/lib/master/service";
import { WoCreateForm } from "../wo-client";

export default async function NewWorkOrderPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "wo:create")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuat Work Order."
      />
    );
  }
  const buildingsResult = await lookupMasterData(auth, "buildings");
  const buildings = buildingsResult.ok
    ? buildingsResult.data.map((row) => ({ id: row.id, name: row.name }))
    : [];

  return (
    <main id="main-content" className="asset-page wr-page wo-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/work-order">Work Orders</Link> / <span aria-current="page">Baru</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Buat Work Order</h1>
          <p>Buat Work Order manual. Konversi dari Work Request tersedia di detail WR.</p>
        </div>
        <Link href="/work-order" className="secondary-button">
          Kembali ke Daftar
        </Link>
      </div>
      <WoCreateForm buildings={buildings} />
    </main>
  );
}
