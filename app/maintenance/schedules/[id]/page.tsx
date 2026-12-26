import Link from "next/link";
import { notFound } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PM_FREQUENCY_LABELS,
  PM_MAINTENANCE_TYPE_LABELS,
  PM_PRIORITY_LABELS,
  PM_SCHEDULE_STATUS_LABELS,
} from "@/lib/pm/rules";
import { parsePmId } from "@/lib/pm/rules";
import { getSchedule } from "@/lib/pm/service";
import { getTechnicianOptions } from "@/lib/pm/page-data";
import MaintenanceTabs from "../../maintenance-tabs";
import { ScheduleActions } from "../../schedule-actions";
import {
  formatDate,
  formatDateTime,
  formatFrequency,
  priorityClass,
  scheduleStatusClass,
} from "../../formatters";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export default async function PmScheduleDetailPage({ params }: PageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka jadwal PM."
      />
    );
  }
  const id = parsePmId((await params).id);
  if (id === null) notFound();
  const result = await getSchedule(auth, id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") notFound();
    return (
      <div className="alert alert-error" role="alert">
        {result.message ?? "Gagal memuat jadwal."}
      </div>
    );
  }
  const schedule = result.data;
  const canUpdate = hasPermission(auth, "pm:schedule-update");
  const canReschedule = hasPermission(auth, "pm:reschedule");
  const canApprovePerm = hasPermission(auth, "pm:schedule-approve");
  const technicians =
    canUpdate || canReschedule ? await getTechnicianOptions() : [];

  const requesterIsSelf = schedule.pendingRequestedById === auth.userId;
  const isChief = auth.role === "CHIEF";
  const isBm = auth.role === "BUILDING_MANAGER";
  const roleRequired =
    schedule.status === "PENDING_APPROVAL" &&
    ((isChief && schedule.pendingRequiresChief && !schedule.pendingChiefApprovedAt) ||
      (isBm && schedule.pendingRequiresBm && !schedule.pendingBmApprovedAt));
  const canActOnApproval = canApprovePerm && roleRequired && !requesterIsSelf;

  const pendingChange =
    schedule.pendingChange && typeof schedule.pendingChange === "object"
      ? JSON.stringify(schedule.pendingChange, null, 2)
      : null;

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> /{" "}
        <Link href="/maintenance/schedules">Schedules</Link> /{" "}
        <span aria-current="page">{schedule.scheduleNumber}</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>
            {schedule.scheduleNumber}{" "}
            <span className={scheduleStatusClass(schedule.status)}>
              {PM_SCHEDULE_STATUS_LABELS[schedule.status]}
            </span>
          </h1>
          <p>
            {schedule.template.name} ({schedule.template.code} v{schedule.template.version}) ·{" "}
            {schedule.asset.code} — {schedule.asset.name} · {schedule.building.name}
          </p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          <Link href={`/assets/${encodeURIComponent(schedule.asset.code)}`} className="secondary-button">
            Lihat Aset
          </Link>
          <Link href="/maintenance/schedules" className="secondary-button">
            Kembali
          </Link>
        </div>
      </div>

      <MaintenanceTabs />

      <div className="pm-detail-grid">
        <div className="pm-main-column">
          <div className="asset-panel">
            <div className="pm-panel-head">
              <div>
                <h3>Ringkasan Jadwal</h3>
                <p>
                  {PM_MAINTENANCE_TYPE_LABELS[schedule.template.maintenanceType]} ·{" "}
                  {formatFrequency(schedule.frequencyType, schedule.frequencyValue, PM_FREQUENCY_LABELS)}
                </p>
              </div>
              <span className={priorityClass(schedule.priority)}>
                {PM_PRIORITY_LABELS[schedule.priority]}
              </span>
            </div>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Jadwal berikutnya</dt>
                <dd>
                  {formatDate(schedule.nextDue)}
                  {schedule.isOverdue
                    ? " · OVERDUE"
                    : schedule.isDueToday
                      ? " · DUE TODAY"
                      : ""}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Terakhir selesai</dt>
                <dd>{formatDateTime(schedule.lastCompletedAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>Terakhir generate WO</dt>
                <dd>{formatDateTime(schedule.lastGeneratedAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>Teknisi</dt>
                <dd>{schedule.assignedTo?.name ?? "Belum ditugaskan"}</dd>
              </div>
              <div className="detail-row">
                <dt>Shutdown / dampak operasional</dt>
                <dd>
                  {schedule.requiresShutdown ? "Perlu shutdown" : "Tanpa shutdown"} ·{" "}
                  {schedule.operationalImpact ? "Berdampak operasional" : "Tidak berdampak operasional"}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Template</dt>
                <dd>
                  <Link href={`/maintenance/templates/${schedule.template.id}`} className="asset-link">
                    <strong>
                      {schedule.template.code} v{schedule.template.version}
                    </strong>
                  </Link>
                  {schedule.template.estimatedDuration
                    ? ` · estimasi ${schedule.template.estimatedDuration} menit`
                    : ""}
                </dd>
              </div>
              <div className="detail-row">
                <dt>Dibuat / diperbarui</dt>
                <dd>
                  {schedule.createdBy.name} · {formatDateTime(schedule.createdAt)} · terakhir{" "}
                  {schedule.updatedBy?.name ?? "Sistem"} · {formatDateTime(schedule.updatedAt)}
                </dd>
              </div>
            </dl>
          </div>

          {schedule.status === "PENDING_APPROVAL" && (
            <div className="asset-banner asset-banner-neutral">
              <div>
                <strong>Menunggu Persetujuan</strong>
                <p>
                  Diajukan oleh {schedule.pendingRequestedBy?.name ?? "—"} ·{" "}
                  {formatDateTime(schedule.pendingRequestedAt)} · {schedule.pendingReason ?? "—"}
                </p>
                <p>
                  Chief:{" "}
                  {schedule.pendingRequiresChief
                    ? schedule.pendingChiefApprovedBy
                      ? `disetujui ${schedule.pendingChiefApprovedBy.name} (${formatDateTime(schedule.pendingChiefApprovedAt)})`
                      : "menunggu"
                    : "tidak diperlukan"}{" "}
                  · BM:{" "}
                  {schedule.pendingRequiresBm
                    ? schedule.pendingBmApprovedBy
                      ? `disetujui ${schedule.pendingBmApprovedBy.name} (${formatDateTime(schedule.pendingBmApprovedAt)})`
                      : "menunggu"
                    : "tidak diperlukan"}
                </p>
              </div>
            </div>
          )}

          {pendingChange && (
            <div className="asset-panel">
              <h3>Perubahan yang Diajukan</h3>
              <pre className="pm-json">{pendingChange}</pre>
            </div>
          )}

          <div className="asset-panel wr-panel">
            <div className="pm-panel-head pm-panel-head-padded">
              <div>
                <h3>Work Order History</h3>
                <p>WO yang dihasilkan dari jadwal PM ini (authoritative execution history).</p>
              </div>
            </div>
            {schedule.workOrders.length === 0 ? (
              <div className="wr-empty">
                <strong>Belum ada Work Order</strong>
                <p>WO dibuat otomatis saat generate due atau saat jadwal jatuh tempo.</p>
              </div>
            ) : (
              <div className="wr-table-wrap">
                <table className="asset-table pm-table">
                  <thead>
                    <tr>
                      <th>WO</th>
                      <th>Judul</th>
                      <th>Status</th>
                      <th>PM Due</th>
                      <th>Template</th>
                      <th>Assignee</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.workOrders.map((wo) => (
                      <tr key={wo.id}>
                        <td>
                          <span className="wr-number">{wo.woNumber}</span>
                        </td>
                        <td>{wo.title}</td>
                        <td>{wo.status}</td>
                        <td>{formatDate(wo.pmDueDate)}</td>
                        <td>{wo.pmTemplateVersion ?? "—"}</td>
                        <td>{wo.assignee?.name ?? "—"}</td>
                        <td>
                          <Link
                            href={`/work-order/${wo.id}`}
                            className="secondary-button wr-detail-link"
                          >
                            Detail WO
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <aside className="pm-side-column">
          <ScheduleActions
            schedule={{
              id: schedule.id,
              updatedAt: schedule.updatedAt,
              status: schedule.status,
              frequencyType: schedule.frequencyType,
              frequencyValue: schedule.frequencyValue,
              priority: schedule.priority,
              requiresShutdown: schedule.requiresShutdown,
              operationalImpact: schedule.operationalImpact,
              assignedToId: schedule.assignedToId,
              pendingRequiresChief: schedule.pendingRequiresChief,
              pendingRequiresBm: schedule.pendingRequiresBm,
              pendingChiefApprovedAt: schedule.pendingChiefApprovedAt,
              pendingBmApprovedAt: schedule.pendingBmApprovedAt,
              pendingReason: schedule.pendingReason,
            }}
            technicians={technicians}
            canUpdate={canUpdate}
            canReschedule={canReschedule}
            canApprove={canActOnApproval}
            canReject={canActOnApproval}
          />

          <div className="asset-panel">
            <h3>Riwayat Jadwal</h3>
            {schedule.logs.length === 0 ? (
              <p className="form-hint">Belum ada log.</p>
            ) : (
              <ul className="pm-timeline">
                {schedule.logs
                  .slice()
                  .reverse()
                  .map((log) => (
                    <li key={log.id}>
                      <strong>{log.action}</strong>
                      <small>
                        {log.actor.name} · {formatDateTime(log.createdAt)}
                      </small>
                      {(log.fromDate || log.toDate) && (
                        <small>
                          {formatDate(log.fromDate)} → {formatDate(log.toDate)}
                        </small>
                      )}
                      {log.fromStatus && log.toStatus && log.fromStatus !== log.toStatus && (
                        <small>
                          {log.fromStatus} → {log.toStatus}
                        </small>
                      )}
                      {log.reason && <p>{log.reason}</p>}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
