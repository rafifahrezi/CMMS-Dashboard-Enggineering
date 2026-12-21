import Link from "next/link";
import AppShell from "@/app/components/app-shell";
import { requirePageAuth } from "@/lib/auth/page-guard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const auth = await requirePageAuth();
  return (
    <AppShell auth={auth} activeHref="/">
      <main id="main-content" className="dashboard-content">
        <div className="page-heading">
          <div>
            <h1>Dashboard</h1>
            <p>Engineering maintenance overview</p>
          </div>

          <div className="date-chip">September 2026</div>
        </div>

        <div className="welcome-card">
          <div>
            <span className="eyebrow">ENGINEER.PU CMMS</span>

            <h2>Maintenance Management Center</h2>

            <p>
              Kelola asset, preventive maintenance, work order, dan histori
              pekerjaan dalam satu sistem.
            </p>
          </div>

          <Link href="/assets" className="primary-button">
            Open Asset Management →
          </Link>
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <span>Total Assets</span>
            <strong>1,247</strong>
            <small>Registered assets</small>
          </div>

          <div className="kpi-card">
            <span>Active</span>
            <strong>1,188</strong>
            <small>95.3% of assets</small>
          </div>

          <div className="kpi-card">
            <span>PM This Month</span>
            <strong>86</strong>
            <small>Scheduled activities</small>
          </div>

          <div className="kpi-card">
            <span>Open WO</span>
            <strong>14</strong>
            <small>Need attention</small>
          </div>
        </div>

        <div className="dashboard-grid">
          <section className="panel">
            <h3>Maintenance Activity</h3>
            <p>Current operational snapshot</p>

            <div className="activity-list">
              <div>
                <span className="activity-dot green" />
                <div>
                  <strong>PM completed</strong>
                  <small>AHU Gedung Utama — 08:40</small>
                </div>
                <b>Completed</b>
              </div>

              <div>
                <span className="activity-dot yellow" />
                <div>
                  <strong>WO in progress</strong>
                  <small>Genset 01 — Electrical</small>
                </div>
                <b>In Progress</b>
              </div>

              <div>
                <span className="activity-dot red" />
                <div>
                  <strong>Asset out of service</strong>
                  <small>Cooling Tower 01 — Gedung G</small>
                </div>
                <b>Attention</b>
              </div>
            </div>
          </section>

          <section className="panel quick-panel">
            <h3>Quick Access</h3>

            <Link href="/assets">▣ Asset Management</Link>

            <Link href="/work-request">◫ Create Work Request</Link>

            <Link href="/work-order">✓ Work Order</Link>

            <Link href="/report">▥ Reports &amp; KPI</Link>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
