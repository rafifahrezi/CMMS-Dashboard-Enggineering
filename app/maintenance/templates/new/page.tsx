import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { getEquipmentTypeOptions } from "@/lib/pm/page-data";
import MaintenanceTabs from "../../maintenance-tabs";
import { TemplateEditor } from "../../template-editor";

export const dynamic = "force-dynamic";

export default async function NewPmTemplatePage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:template-manage")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuat template PM."
      />
    );
  }
  const equipmentTypes = await getEquipmentTypeOptions();

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> /{" "}
        <Link href="/maintenance/templates">Templates</Link> / <span>Baru</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Template Baru</h1>
          <p>Template dibuat sebagai DRAFT. Publish setelah checklist lengkap.</p>
        </div>
        <Link href="/maintenance/templates" className="secondary-button">
          Kembali
        </Link>
      </div>
      <MaintenanceTabs />
      <TemplateEditor mode="create" equipmentTypes={equipmentTypes} />
    </main>
  );
}
