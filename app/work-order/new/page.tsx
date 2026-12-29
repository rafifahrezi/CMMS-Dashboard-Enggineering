import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import CreateWorkOrderForm from "./create-work-order-form";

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

  return (
    <main id="main-content" className="wo-create-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/work-order">Work Orders</Link> / <span aria-current="page">Baru</span>
      </nav>
      <header className="wo-create-header">
        <h1>Buat Work Order Baru</h1>
        <p>Mode Convert WR / Pembuatan Manual • Building otomatis snapshot dari aset</p>
      </header>
      <div className="wo-create-card">
        <CreateWorkOrderForm />
      </div>
    </main>
  );
}
