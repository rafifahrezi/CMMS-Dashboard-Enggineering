import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  getInventoryBuildings,
  getInventoryEquipmentTypes,
} from "@/lib/inventory/page-data";
import { PartForm } from "../../inventory-client";

export const dynamic = "force-dynamic";

export default async function InventoryPartNewPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "inv:part-manage")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuat master part."
      />
    );
  }
  const [buildings, equipmentTypes] = await Promise.all([
    getInventoryBuildings(auth),
    getInventoryEquipmentTypes(),
  ]);
  return (
    <main id="main-content" className="asset-page pm-page inv-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Inventory</span> / <Link href="/inventory/parts">Parts</Link> /{" "}
        <span aria-current="page">Baru</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Part Baru</h1>
          <p>Tambahkan master part. Saldo stok awal hanya dapat dibuat melalui transaksi penerimaan.</p>
        </div>
        <div className="asset-header-actions">
          <Link href="/inventory/parts" className="secondary-button">Kembali</Link>
        </div>
      </div>
      <PartForm buildings={buildings} equipmentTypes={equipmentTypes} />
    </main>
  );
}
