import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  PM_FREQUENCY_LABELS,
  PM_MAINTENANCE_TYPE_LABELS,
  PM_PRIORITY_LABELS,
  PM_SCHEDULE_STATUS_LABELS,
} from "@/lib/pm/rules";
import {
  getPmStats,
  listAssetsWithoutActivePlan,
  listRecentActivity,
  listSchedules,
} from "@/lib/pm/service";
import type { PmScheduleListFilters } from "@/lib/pm/schemas";
import { GenerateDueButton } from "./pm-widgets";
import MaintenanceTabs from "./maintenance-tabs";
import {
  formatDate,
  formatFrequency,
  priorityClass,
  scheduleStatusClass,
} from "./formatters";

export const dynamic = "force-dynamic";

function baseFilters(override: Partial<PmScheduleListFilters>): PmScheduleListFilters {
  return {
    sort: "nextDue",
    order: "asc",
    page: 1,
    pageSize: 20,
    ...override,
  };
}

export default async function MaintenanceOverviewPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka modul Maintenance."
      />
    );
  }

  const [statsResult, upcomingResult, overdueResult, activityResult, uncoveredResult] =
    await Promise.all([
      getPmStats(auth),
      listSchedules(auth, baseFilters({ upcoming: true, pageSize: 8 })),
      listSchedules(auth, baseFilters({ overdue: true, pageSize: 5 })),
      listRecentActivity(auth, 8),
      listAssetsWithoutActivePlan(auth, 8),
    ]);

  const stats = statsResult.ok ? statsResult.data : null;
  const upcoming = upcomingResult.ok ? upcomingResult.data.rows : [];
  const overdue = overdueResult.ok ? overdueResult.data.rows : [];
  const activity = activityResult.ok ? activityResult.data : [];
  const uncovered = uncoveredResult.ok ? uncoveredResult.data : [];
  const canCreateSchedule = hasPermission(auth, "pm:schedule-create");
  const canManageTemplates = hasPermission(auth, "pm:template-manage");
  const canGenerate = hasPermission(auth, "pm:generate");

  const kpis = stats
    ? [
        {
          label: "Total Maintenance Plans",
          value: String(stats.totalSchedules),
          caption: "Seluruh jadwal PM dalam scope",
          href: "/maintenance/schedules",
        },
        {
          label: "Active Plans",
          value: String(stats.activeSchedules),
          caption: "Operational",
          href: "/maintenance/schedules?status=ACTIVE",
        },
        {
          label: "Upcoming",
          value: String(stats.upcoming),
          caption: "Next 30 days",
          href: "/maintenance/schedules?upcoming=true",
        },
        {
          label: "Overdue",
          value: String(stats.overdue),
          caption: "Requires action",
          href: "/maintenance/schedules?overdue=true",
        },
        {
          label: "Due Today",
          value: String(stats.dueToday),
          caption: "Jatuh tempo hari ini (WIB)",
          href: "/maintenance/calendar?view=day",
        },
        {
          label: "Generated WOs",
          value: String(stats.generatedWos),
          caption: "Work Order dari PM",
          href: "/maintenance/history",
        },
        {
          label: "Completed Maintenance",
          value: String(stats.completedMaintenance),
          caption: "WO terverifikasi/closed",
          href: "/maintenance/history",
        },
        {
          label: "PM Compliance",
          value: stats.complianceRate === null ? "N/A" : `${stats.complianceRate}%`,
          caption:
            stats.eligibleDue === 0
              ? "Belum ada WO PM jatuh tempo"
              : `${stats.onTimeCompleted}/${stats.eligibleDue} on-time`,
          href: "/maintenance/compliance",
        },
      ]
    : [];

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span>Maintenance</span> / <span aria-current="page">Overview</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Maintenance Overview</h1>
          <p>
            Monitor maintenance plans, scheduled activities, preventive maintenance compliance,
            dan performa aset.
          </p>
        </div>
        <div className="asset-header-actions pm-header-actions">
          {canManageTemplates && (
            <Link href="/maintenance/templates/new" className="secondary-button">
              + Template
            </Link>
          )}
          {canCreateSchedule && (
            <Link href="/maintenance/schedules#create" className="primary-button">
              + Jadwal PM
            </Link>
          )}
          <Link href="/maintenance/calendar" className="secondary-button">
            Calendar
          </Link>
        </div>
      </div>

      <MaintenanceTabs />

      {canGenerate && (
        <div className="pm-toolbar">
          <GenerateDueButton />
        </div>
      )}

      {!stats ? (
        <div className="alert alert-error" role="alert">
          Gagal memuat ringkasan Maintenance.
        </div>
      ) : (
        <>
          <section className="kpi-grid pm-kpi-grid" aria-label="Key performance indicators">
            {kpis.map((kpi) => (
              <Link key={kpi.label} href={kpi.href} className="kpi-card kpi-link">
                <span>{kpi.label}</span>
                <strong>{kpi.value}</strong>
                <small>{kpi.caption}</small>
              </Link>
            ))}
          </section>

          <section className="pm-section-grid">
            <div className="asset-panel">
              <div className="pm-panel-head">
                <div>
                  <h3>Maintenance Attention</h3>
                  <p>Item yang membutuhkan tindakan operasional.</p>
                </div>
                <Link href="/maintenance/schedules?overdue=true" className="secondary-button">
                  Lihat Overdue
                </Link>
              </div>
              <div className="pm-alert-list">
                <Link href="/maintenance/schedules?overdue=true" className="pm-alert-row pm-alert-danger">
                  <strong>{stats.overdue}</strong>
                  <span>Overdue maintenance</span>
                </Link>
                <Link href="/maintenance/calendar?view=day" className="pm-alert-row pm-alert-amber">
                  <strong>{stats.dueToday}</strong>
                  <span>Jatuh tempo hari ini</span>
                </Link>
                <Link href="/maintenance/schedules?status=PENDING_APPROVAL" className="pm-alert-row pm-alert-amber">
                  <strong>{stats.pendingApproval}</strong>
                  <span>Menunggu persetujuan</span>
                </Link>
                <Link href="/maintenance/schedules?status=PENDING_APPROVAL" className="pm-alert-row pm-alert-info">
                  <strong>{stats.pendingMyApproval}</strong>
                  <span>Menunggu persetujuan Anda</span>
                </Link>
                <Link href="/maintenance/compliance" className="pm-alert-row pm-alert-neutral">
                  <strong>{stats.assetsWithoutActivePlan}</strong>
                  <span>Aset tanpa active plan</span>
                </Link>
              </div>
              {uncovered.length > 0 && (
                <div className="pm-subsection">
                  <h4>Aset tanpa active maintenance plan</h4>
                  <ul className="pm-compact-list">
                    {uncovered.map((asset) => (
                      <li key={asset.id}>
                        <Link href={`/assets/${encodeURIComponent(asset.code)}`} className="asset-link">
                          <strong>{asset.code}</strong> — {asset.name}
                        </Link>
                        <small>
                          {asset.equipmentTypeName} · {asset.buildingName}
                        </small>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="asset-panel">
              <div className="pm-panel-head">
                <div>
                  <h3>Upcoming Maintenance</h3>
                  <p>Jadwal aktif berikutnya berdasarkan next due.</p>
                </div>
                <Link href="/maintenance/schedules" className="secondary-button">
                  View All
                </Link>
              </div>
              {upcoming.length === 0 ? (
                <div className="wr-empty">
                  <strong>Belum ada jadwal mendatang</strong>
                  <p>Jadwal PM aktif akan muncul di sini.</p>
                </div>
              ) : (
                <div className="wr-table-wrap">
                  <table className="asset-table pm-table">
                    <thead>
                      <tr>
                        <th>Schedule</th>
                        <th>Plan / Template</th>
                        <th>Asset</th>
                        <th>Building</th>
                        <th>Due</th>
                        <th>Priority</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcoming.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="wr-number">{row.scheduleNumber}</span>
                          </td>
                          <td>
                            <strong>{row.template.name}</strong>
                            <small>
                              {row.template.code} v{row.template.version} ·{" "}
                              {PM_MAINTENANCE_TYPE_LABELS[row.template.maintenanceType]} ·{" "}
                              {formatFrequency(
                                row.frequencyType,
                                row.frequencyValue,
                                PM_FREQUENCY_LABELS,
                              )}
                            </small>
                          </td>
                          <td>
                            <strong>{row.asset.code}</strong>
                            <small>{row.asset.name}</small>
                          </td>
                          <td>{row.building.name}</td>
                          <td>{formatDate(row.nextDue)}</td>
                          <td>
                            <span className={priorityClass(row.priority)}>
                              {PM_PRIORITY_LABELS[row.priority]}
                            </span>
                          </td>
                          <td>
                            <span className={scheduleStatusClass(row.status)}>
                              {PM_SCHEDULE_STATUS_LABELS[row.status]}
                            </span>
                          </td>
                          <td>
                            <Link
                              href={`/maintenance/schedules/${row.id}`}
                              className="secondary-button wr-detail-link"
                            >
                              Detail
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="pm-section-grid">
            <div className="asset-panel">
              <div className="pm-panel-head">
                <div>
                  <h3>Overdue Maintenance</h3>
                  <p>Jadwal aktif yang melewati due date.</p>
                </div>
              </div>
              {overdue.length === 0 ? (
                <div className="wr-empty">
                  <strong>Tidak ada overdue</strong>
                  <p>Semua jadwal aktif masih dalam jadwal.</p>
                </div>
              ) : (
                <ul className="pm-compact-list">
                  {overdue.map((row) => (
                    <li key={row.id}>
                      <Link href={`/maintenance/schedules/${row.id}`} className="asset-link">
                        <strong>{row.scheduleNumber}</strong> — {row.template.name} ·{" "}
                        {row.asset.name}
                      </Link>
                      <small>
                        Due {formatDate(row.nextDue)} · {row.building.name} ·{" "}
                        {PM_PRIORITY_LABELS[row.priority]}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="asset-panel">
              <div className="pm-panel-head">
                <div>
                  <h3>Recent Maintenance Activity</h3>
                  <p>Event operasional terbaru dari jadwal PM.</p>
                </div>
              </div>
              {activity.length === 0 ? (
                <div className="wr-empty">
                  <strong>Belum ada aktivitas</strong>
                  <p>Aktivitas pembuatan, approval, reschedule, dan generate WO akan tercatat.</p>
                </div>
              ) : (
                <ul className="pm-compact-list">
                  {activity.map((item) => (
                    <li key={item.id}>
                      <Link href={`/maintenance/schedules/${item.scheduleId}`} className="asset-link">
                        <strong>{item.action}</strong> — {item.scheduleNumber}
                      </Link>
                      <small>
                        {item.templateName} · {item.assetName} · {item.actor?.name ?? "Sistem"} ·{" "}
                        {formatDate(item.createdAt)}
                        {item.reason ? ` · ${item.reason}` : ""}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
