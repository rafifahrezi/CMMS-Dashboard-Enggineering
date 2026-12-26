import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { prisma } from "@/lib/prisma";
import { parsePmId, PM_TEMPLATE_STATUS_LABELS } from "@/lib/pm/rules";
import { getTemplate } from "@/lib/pm/service";
import { getEquipmentTypeOptions } from "@/lib/pm/page-data";
import MaintenanceTabs from "../../maintenance-tabs";
import { TemplateEditor } from "../../template-editor";
import { TemplateLifecycleActions } from "../../pm-widgets";
import { formatDateTime, templateStatusClass } from "../../formatters";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export default async function PmTemplateDetailPage({ params }: PageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka template PM."
      />
    );
  }
  const id = parsePmId((await params).id);
  if (id === null) notFound();
  const [result, equipmentTypes] = await Promise.all([
    getTemplate(auth, id),
    getEquipmentTypeOptions(),
  ]);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") notFound();
    return (
      <div className="alert alert-error" role="alert">
        {result.message ?? "Gagal memuat template."}
      </div>
    );
  }
  const template = result.data;
  const history = await prisma.pmTemplate.findMany({
    where: { code: template.code },
    select: { id: true, version: true, status: true, updatedAt: true },
    orderBy: { version: "desc" },
  });
  const canManage = hasPermission(auth, "pm:template-manage");

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> /{" "}
        <Link href="/maintenance/templates">Templates</Link> /{" "}
        <span aria-current="page">{template.code}</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>
            {template.name}{" "}
            <span className={templateStatusClass(template.status)}>
              {PM_TEMPLATE_STATUS_LABELS[template.status]}
            </span>
          </h1>
          <p>
            {template.code} · {template.versionLabel} · {template.equipmentType.name} ·{" "}
            {template.itemCount} checklist item · {template.scheduleCount} schedule
          </p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          {canManage && (
            <TemplateLifecycleActions
              template={{
                id: template.id,
                status: template.status,
                updatedAt: template.updatedAt,
                version: template.version,
                code: template.code,
              }}
            />
          )}
          <Link href="/maintenance/templates" className="secondary-button">
            Kembali
          </Link>
        </div>
      </div>

      <MaintenanceTabs />

      <div className="pm-section-grid pm-section-grid-narrow">
        <div>
          <TemplateEditor
            mode="edit"
            equipmentTypes={equipmentTypes}
            initial={{
              id: template.id,
              code: template.code,
              name: template.name,
              description: template.description,
              equipmentTypeId: template.equipmentTypeId,
              maintenanceType: template.maintenanceType,
              priority: template.priority,
              estimatedDuration: template.estimatedDuration,
              requiresShutdown: template.requiresShutdown,
              operationalImpact: template.operationalImpact,
              instructions: template.instructions,
              safetyInstructions: template.safetyInstructions,
              status: template.status,
              updatedAt: template.updatedAt,
              items: template.items.map((item) => ({
                title: item.title,
                instructions: item.instructions,
                itemType: item.itemType,
                isRequired: item.isRequired,
                unit: item.unit,
                minValue: item.minValue,
                maxValue: item.maxValue,
                expectedObservation: item.expectedObservation,
                safetyInstruction: item.safetyInstruction,
              })),
            }}
          />
        </div>
        <aside className="pm-side-column">
          <div className="asset-panel">
            <h3>Version History</h3>
            <ul className="pm-compact-list">
              {history.map((row) => (
                <li key={row.id}>
                  <Link href={`/maintenance/templates/${row.id}`} className="asset-link">
                    <strong>v{row.version}</strong>
                  </Link>
                  <small>
                    {PM_TEMPLATE_STATUS_LABELS[row.status]} · {formatDateTime(row.updatedAt.toISOString())}
                  </small>
                </li>
              ))}
            </ul>
          </div>
          <div className="asset-panel">
            <h3>Metadata</h3>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Dibuat</dt>
                <dd>
                  {template.createdBy.name} · {formatDateTime(template.createdAt)}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Diperbarui</dt>
                <dd>
                  {template.updatedBy?.name ?? "Sistem"} · {formatDateTime(template.updatedAt)}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Perlu shutdown</dt>
                <dd>{template.requiresShutdown ? "Ya" : "Tidak"}</dd>
              </div>
              <div className="detail-row">
                <dt>Dampak operasional</dt>
                <dd>{template.operationalImpact ? "Ya" : "Tidak"}</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </main>
  );
}
