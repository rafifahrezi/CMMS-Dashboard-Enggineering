import Link from "next/link";
import AccessDenied from "@/app/components/access-denied";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { prisma } from "@/lib/prisma";
import { pmScope } from "@/lib/pm/scope";
import {
  PM_PRIORITY_LABELS,
  PM_SCHEDULE_STATUS_LABELS,
} from "@/lib/pm/rules";
import { type PmScheduleListFilters } from "@/lib/pm/schemas";
import { getPmStats, listSchedules } from "@/lib/pm/service";
import MaintenanceTabs from "../maintenance-tabs";
import { formatDate, priorityClass, scheduleStatusClass } from "../formatters";

export const dynamic = "force-dynamic";

function baseFilters(override: Partial<PmScheduleListFilters>): PmScheduleListFilters {
  return { sort: "nextDue", order: "asc", page: 1, pageSize: 20, ...override };
}

export default async function MaintenanceCompliancePage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "pm:read")) {
    return (
      <AccessDenied
        title="Akses ditolak"
        message="Anda tidak memiliki izin untuk membuka halaman Compliance."
      />
    );
  }

  const now = new Date();
  const [statsResult, overdueResult, pendingResult, eligibleWos] = await Promise.all([
    getPmStats(auth),
    listSchedules(auth, baseFilters({ overdue: true, pageSize: 30 })),
    listSchedules(auth, baseFilters({ status: ["PENDING_APPROVAL"], pageSize: 30 })),
    prisma.workOrder.findMany({
      where: {
        AND: [
          { pmScheduleId: { not: null } },
          { pmSchedule: { is: pmScope(auth) } },
          { pmDueDate: { not: null, lte: now } },
          { status: { not: "CANCELLED" } },
        ],
      },
      select: {
        pmDueDate: true,
        doneAt: true,
        building: { select: { id: true, buildingCode: true, buildingName: true } },
      },
    }),
  ]);

  const stats = statsResult.ok ? statsResult.data : null;
  const overdue = overdueResult.ok ? overdueResult.data.rows : [];
  const pending = pendingResult.ok ? pendingResult.data.rows : [];

  const buildingMap = new Map<
    number,
    { code: string; name: string; eligible: number; onTime: number }
  >();
  for (const wo of eligibleWos) {
    const current = buildingMap.get(wo.building.id) ?? {
      code: wo.building.buildingCode,
      name: wo.building.buildingName,
      eligible: 0,
      onTime: 0,
    };
    current.eligible += 1;
    if (wo.doneAt && wo.pmDueDate && wo.doneAt <= wo.pmDueDate) current.onTime += 1;
    buildingMap.set(wo.building.id, current);
  }
  const buildingRows = [...buildingMap.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  return (
    <main id="main-content" className="asset-page pm-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/maintenance">Maintenance</Link> /{" "}
        <span aria-current="page">Compliance</span>
      </nav>
      <div className="page-heading asset-page-header">
        <div>
          <h1>Compliance &amp; Reliability</h1>
          <p>
            Preventive maintenance compliance, schedule adherence, backlog, dan overdue berdasarkan
            data Work Order aktual.
          </p>
        </div>
        <Link href="/maintenance/history" className="secondary-button">
          Maintenance History
        </Link>
      </div>

      <MaintenanceTabs />

      {!stats ? (
        <div className="alert alert-error" role="alert">
          Gagal memuat metrik compliance.
        </div>
      ) : (
        <>
          <section className="kpi-grid pm-kpi-grid" aria-label="Compliance metrics">
            <div className="kpi-card">
              <span>PM Compliance</span>
              <strong>{stats.complianceRate === null ? "N/A" : `${stats.complianceRate}%`}</strong>
              <small>
                {stats.eligibleDue === 0
                  ? "Belum ada WO PM jatuh tempo"
                  : `${stats.onTimeCompleted} on-time / ${stats.eligibleDue} eligible WO`}
              </small>
            </div>
            <div className="kpi-card">
              <span>Eligible PM WOs</span>
              <strong>{stats.eligibleDue}</strong>
              <small>pmDueDate &le; sekarang, bukan CANCELLED</small>
            </div>
            <div className="kpi-card">
              <span>On-time Completion</span>
              <strong>{stats.onTimeCompleted}</strong>
              <small>doneAt &le; pmDueDate</small>
            </div>
            <div className="kpi-card">
              <span>Overdue Rate</span>
              <strong>{stats.overdueRate === null ? "N/A" : `${stats.overdueRate}%`}</strong>
              <small>
                {stats.overdue} overdue dari {stats.activeSchedules} jadwal aktif
              </small>
            </div>
          </section>

          <div className="pm-section-grid">
            <div className="asset-panel">
              <h3>Compliance per Building</h3>
              <p className="form-hint">
                Dihitung dari WO PM dengan pmDueDate &le; sekarang; on-time bila selesai sebelum
                atau tepat pada due date.
              </p>
              {buildingRows.length === 0 ? (
                <div className="wr-empty">
                  <strong>Belum ada data eligible</strong>
                  <p>Compliance akan muncul setelah ada WO PM yang jatuh tempo.</p>
                </div>
              ) : (
                <div className="wr-table-wrap">
                  <table className="asset-table pm-table">
                    <thead>
                      <tr>
                        <th>Building</th>
                        <th>Eligible</th>
                        <th>On-time</th>
                        <th>Compliance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buildingRows.map((row) => {
                        const rate =
                          row.eligible === 0
                            ? "N/A"
                            : `${Math.round((row.onTime / row.eligible) * 1000) / 10}%`;
                        return (
                          <tr key={row.code}>
                            <td>
                              <strong>{row.name}</strong>
                              <small>{row.code}</small>
                            </td>
                            <td>{row.eligible}</td>
                            <td>{row.onTime}</td>
                            <td>{rate}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="asset-panel">
              <h3>Backlog &amp; Pending Approval</h3>
              <div className="pm-alert-list">
                <div className="pm-alert-row pm-alert-danger">
                  <strong>{stats.overdue}</strong>
                  <span>Overdue schedules</span>
                </div>
                <div className="pm-alert-row pm-alert-amber">
                  <strong>{stats.pendingApproval}</strong>
                  <span>Pending schedule approval</span>
                </div>
                <div className="pm-alert-row pm-alert-info">
                  <strong>{stats.upcoming}</strong>
                  <span>Upcoming dalam 30 hari</span>
                </div>
                <div className="pm-alert-row pm-alert-neutral">
                  <strong>{stats.assetsWithoutActivePlan}</strong>
                  <span>Aset tanpa active plan</span>
                </div>
              </div>
            </div>
          </div>

          <div className="asset-panel wr-panel">
            <div className="pm-panel-head pm-panel-head-padded">
              <div>
                <h3>Overdue Schedules</h3>
                <p>Jadwal aktif dengan nextDue sebelum hari ini (WIB).</p>
              </div>
              <Link href="/maintenance/schedules?overdue=true" className="secondary-button">
                View All
              </Link>
            </div>
            {overdue.length === 0 ? (
              <div className="wr-empty">
                <strong>Tidak ada overdue</strong>
                <p>Semua jadwal aktif masih dalam jadwal.</p>
              </div>
            ) : (
              <div className="wr-table-wrap">
                <table className="asset-table pm-table">
                  <thead>
                    <tr>
                      <th>Schedule</th>
                      <th>Template</th>
                      <th>Asset / Building</th>
                      <th>Due</th>
                      <th>Priority</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overdue.map((row) => (
                      <tr key={row.id} className="pm-row-overdue">
                        <td>
                          <span className="wr-number">{row.scheduleNumber}</span>
                        </td>
                        <td>{row.template.name}</td>
                        <td>
                          {row.asset.code} — {row.asset.name}
                          <small>{row.building.name}</small>
                        </td>
                        <td>{formatDate(row.nextDue)}</td>
                        <td>
                          <span className={priorityClass(row.priority)}>
                            {PM_PRIORITY_LABELS[row.priority]}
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

          <div className="asset-panel wr-panel">
            <div className="pm-panel-head pm-panel-head-padded">
              <div>
                <h3>Pending Schedule Approvals</h3>
                <p>Perubahan jadwal yang menunggu Chief / Building Manager.</p>
              </div>
              <Link
                href="/maintenance/schedules?status=PENDING_APPROVAL"
                className="secondary-button"
              >
                View All
              </Link>
            </div>
            {pending.length === 0 ? (
              <div className="wr-empty">
                <strong>Tidak ada approval pending</strong>
                <p>Semua perubahan jadwal telah diputuskan.</p>
              </div>
            ) : (
              <div className="wr-table-wrap">
                <table className="asset-table pm-table">
                  <thead>
                    <tr>
                      <th>Schedule</th>
                      <th>Template</th>
                      <th>Asset</th>
                      <th>Pemohon</th>
                      <th>Alasan</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <span className="wr-number">{row.scheduleNumber}</span>
                        </td>
                        <td>{row.template.name}</td>
                        <td>{row.asset.name}</td>
                        <td>{row.pendingRequestedBy?.name ?? "—"}</td>
                        <td>{row.pendingReason ?? "—"}</td>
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
                            Tinjau
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
