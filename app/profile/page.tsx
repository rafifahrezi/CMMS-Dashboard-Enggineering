import Link from "next/link";
import AppShell from "@/app/components/app-shell";
import { prisma } from "@/lib/prisma";
import { getOwnSessions } from "@/lib/auth/account";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";
import { ROLE_NAMES } from "@/lib/authorization/permissions";
import { ACCOUNT_STATUS_META, deriveAccountStatus } from "@/lib/users/status";
import {
  ChangePasswordForm,
  OwnProfileForm,
  SessionsPanel,
} from "@/app/profile/profile-forms";

export const dynamic = "force-dynamic";

const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function ProfilePage() {
  const auth = await requirePageAuth();
  const [user, sessions] = await Promise.all([
    prisma.user.findUnique({
      where: { id: auth.userId },
      select: {
        employeeCode: true,
        name: true,
        email: true,
        username: true,
        isActive: true,
        isLocked: true,
        lockedUntil: true,
        lastLoginAt: true,
        mfa: { select: { enabledAt: true } },
      },
    }),
    getOwnSessions(auth.userId, auth.sessionId),
  ]);

  const status = user ? deriveAccountStatus(user) : "ACTIVE";
  const statusMeta = ACCOUNT_STATUS_META[status];

  return (
    <AppShell auth={auth} activeHref="/profile">
      <main id="main-content" className="asset-page">
        <div className="page-heading">
          <div>
            <h1>Profil Saya</h1>
            <p>Kelola profil, password, dan sesi aktif akun Anda.</p>
          </div>
          {user && (
            <span className={`status-badge ${statusMeta.className}`}>
              {statusMeta.label}
            </span>
          )}
        </div>

        <section className="detail-grid">
          <div className="asset-panel detail-card">
            <div className="detail-card-header detail-card-section">
              <h2>Informasi Akun</h2>
            </div>
            <div className="detail-card-section">
              <div className="detail-fields">
                <div>
                  <span>NIP / Kode</span>
                  <strong>{auth.employeeCode}</strong>
                </div>
                <div>
                  <span>Username</span>
                  <strong>{auth.username}</strong>
                </div>
                <div>
                  <span>Email</span>
                  <strong>{auth.email}</strong>
                </div>
                <div>
                  <span>Role</span>
                  <strong>{ROLE_NAMES[auth.role]}</strong>
                </div>
                <div>
                  <span>Login terakhir</span>
                  <strong>
                    {user?.lastLoginAt
                      ? dateTimeFormat.format(user.lastLoginAt)
                      : "—"}
                  </strong>
                </div>
                <div>
                  <span>MFA</span>
                  <strong>{user?.mfa?.enabledAt ? "Aktif" : "Belum aktif"}</strong>
                </div>
              </div>
            </div>
          </div>

          <div className="asset-panel detail-card">
            <div className="detail-card-header detail-card-section">
              <h2>Scope Akses</h2>
            </div>
            <div className="detail-card-section">
              <div className="detail-fields">
                <div>
                  <span>Cakupan gedung</span>
                  <strong>
                    {auth.globalBuildingScope ? "Global (semua gedung)" : "Gedung tertentu"}
                  </strong>
                </div>
                <div>
                  <span>Pembatasan family</span>
                  <strong>
                    {auth.familyRestrictions.length > 0
                      ? auth.familyRestrictions.join(", ")
                      : "Semua family"}
                  </strong>
                </div>
              </div>
              {!auth.globalBuildingScope && auth.buildingIds.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div className="user-scope-list">
                    {auth.buildingIds.map((id) => (
                      <span key={id} className="chip">
                        Gedung #{id}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {!auth.globalBuildingScope && (
                <p className="detail-description">
                  Scope dikelola oleh Admin melalui halaman User Management.
                </p>
              )}
            </div>
          </div>
        </section>

        <section className="asset-panel detail-card" aria-labelledby="own-profile-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="own-profile-heading">Ubah Nama</h2>
          </div>
          <div className="detail-card-section">
            <OwnProfileForm initialName={auth.name} />
          </div>
        </section>

        <section className="asset-panel detail-card" aria-labelledby="own-password-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="own-password-heading">Ganti Password</h2>
            <p>Mengganti password akan mencabut sesi lain yang masih aktif.</p>
          </div>
          <div className="detail-card-section">
            <ChangePasswordForm />
          </div>
        </section>

        <section className="asset-panel detail-card" aria-labelledby="own-sessions-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="own-sessions-heading">Sesi Aktif</h2>
            <p>
              {sessions.length} sesi aktif untuk akun ini.
              {hasPermission(auth, "user.view") && (
                <>
                  {" "}
                  <Link href="/users" className="table-action">
                    Kelola users
                  </Link>
                </>
              )}
            </p>
          </div>
          <SessionsPanel sessions={sessions} />
        </section>
      </main>
    </AppShell>
  );
}
