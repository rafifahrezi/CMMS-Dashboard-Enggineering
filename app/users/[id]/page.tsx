import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AccessForm,
  AuditLogTable,
  ProfileForm,
  SecurityActions,
  StatusActions,
} from "@/app/users/user-actions";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  GLOBAL_SCOPE_ROLES,
  isRoleCode,
  ROLE_NAMES,
  ROLES,
  type RoleCode,
} from "@/lib/authorization/permissions";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { ACCOUNT_STATUS_META, deriveAccountStatus } from "@/lib/users/status";
import { getUser, listUserAudit } from "@/services/user.service";

const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

type UserDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function UserDetailPage({ params }: UserDetailPageProps) {
  const auth = await requirePageAuth();
  const { id } = await params;
  const userId = Number.parseInt(id, 10);
  if (!Number.isInteger(userId) || userId <= 0) notFound();

  const found = await getUser(auth, userId);
  if (!found.ok) notFound();
  const user = found.user;

  const canUpdate = hasPermission(auth, "user.update");
  const canAssignRole = hasPermission(auth, "user.role.assign");
  const canDisable = hasPermission(auth, "user.disable");
  const canRevokeSessions = hasPermission(auth, "user.session.revoke");
  const canViewAudit = hasPermission(auth, "audit.view");
  const isSelf = auth.userId === user.id;
  const status = deriveAccountStatus(user);
  const statusMeta = ACCOUNT_STATUS_META[status];
  const roleGlobal =
    isRoleCode(user.role.code) && GLOBAL_SCOPE_ROLES.includes(user.role.code);

  const [buildings, families, audit] = await Promise.all([
    prisma.building.findMany({
      where: {
        status: true,
        ...(auth.globalBuildingScope ? {} : { id: { in: auth.buildingIds } }),
      },
      orderBy: { buildingName: "asc" },
      select: { id: true, buildingName: true },
    }),
    prisma.equipmentType.findMany({
      where: { isActive: true, equipmentFamily: { not: "" } },
      distinct: ["equipmentFamily"],
      orderBy: { equipmentFamily: "asc" },
      select: { equipmentFamily: true },
    }),
    canViewAudit
      ? listUserAudit(auth, userId, { page: 1, pageSize: 20 })
      : Promise.resolve(null),
  ]);

  const familyOptions = families
    .map((family) => family.equipmentFamily)
    .filter((family): family is string => Boolean(family));
  const roleOptions = ROLES.map((code: RoleCode) => ({
    code,
    name: ROLE_NAMES[code],
  }));
  const buildingOptions = buildings.map((building) => ({
    id: building.id,
    name: building.buildingName,
  }));

  return (
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> / <Link href="/users">User Management</Link>{" "}
        / <span aria-current="page">{user.name}</span>
      </nav>

      <div className="asset-detail-header">
        <div className="detail-title-row">
          <div>
            <h1>{user.name}</h1>
            <p>
              NIP <strong>{user.employeeCode}</strong> · @{user.username}
            </p>
          </div>
          <span className={`status-badge ${statusMeta.className}`}>
            {statusMeta.label}
          </span>
        </div>
        <div className="detail-actions">
          <Link href="/users" className="secondary-button">
            ← Kembali
          </Link>
        </div>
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
                <strong>{user.employeeCode}</strong>
              </div>
              <div>
                <span>Username</span>
                <strong>{user.username}</strong>
              </div>
              <div>
                <span>Email</span>
                <strong>{user.email}</strong>
              </div>
              <div>
                <span>Role</span>
                <strong>
                  {user.role.name} ({user.role.code})
                </strong>
              </div>
              <div>
                <span>Login terakhir</span>
                <strong>
                  {user.lastLoginAt
                    ? dateTimeFormat.format(user.lastLoginAt)
                    : "Belum pernah"}
                </strong>
              </div>
              <div>
                <span>MFA</span>
                <strong>{user.mfaEnabled ? "Aktif" : "Belum aktif"}</strong>
              </div>
              <div>
                <span>Wajib ganti password</span>
                <strong>{user.mustChangePassword ? "Ya" : "Tidak"}</strong>
              </div>
              <div>
                <span>Dibuat</span>
                <strong>{dateTimeFormat.format(user.createdAt)}</strong>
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
                <strong>{roleGlobal ? "Global (semua gedung)" : "Gedung tertentu"}</strong>
              </div>
              <div>
                <span>Jumlah gedung</span>
                <strong>{user.buildings.length}</strong>
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <span className="filter-field">
                <label>Gedung ditugaskan</label>
              </span>
              {user.buildings.length > 0 ? (
                <div className="user-scope-list">
                  {user.buildings.map((building) => (
                    <span key={building.id} className="chip">
                      {building.code} — {building.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="detail-description">
                  {roleGlobal
                    ? "Role global tidak memerlukan penugasan gedung."
                    : "Belum ada gedung ditugaskan."}
                </p>
              )}
            </div>
            <div style={{ marginTop: 14 }}>
              <span className="filter-field">
                <label>Pembatasan family</label>
              </span>
              {user.familyRestrictions.length > 0 ? (
                <div className="user-scope-list">
                  {user.familyRestrictions.map((family) => (
                    <span key={family} className="chip chip-muted">
                      {family}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="detail-description">Tidak ada pembatasan family.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {isSelf && canUpdate && (
        <section className="asset-panel detail-card" aria-labelledby="self-profile-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="self-profile-heading">Edit Profil Sendiri</h2>
            <p>Email akun sendiri tidak dapat diubah dari halaman ini.</p>
          </div>
          <div className="detail-card-section">
            <ProfileForm
              userId={user.id}
              initialName={user.name}
              initialEmail={user.email}
              allowEmail={false}
            />
          </div>
        </section>
      )}

      {!isSelf && canUpdate && (
        <section className="asset-panel detail-card" aria-labelledby="profile-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="profile-heading">Edit Profil</h2>
            <p>Ubah nama dan email user.</p>
          </div>
          <div className="detail-card-section">
            <ProfileForm
              userId={user.id}
              initialName={user.name}
              initialEmail={user.email}
              allowEmail
            />
          </div>
        </section>
      )}

      {!isSelf && canAssignRole && (
        <section className="asset-panel detail-card" aria-labelledby="access-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="access-heading">Role &amp; Scope</h2>
            <p>
              Role dan gedung diubah bersama secara atomik. Perubahan berlaku pada
              sesi aktif user tanpa perlu login ulang.
            </p>
          </div>
          <div className="detail-card-section">
            <AccessForm
              userId={user.id}
              roles={roleOptions}
              buildings={buildingOptions}
              familyOptions={familyOptions}
              initialRoleCode={user.role.code as RoleCode}
              initialBuildingIds={user.buildingIds}
              initialFamilies={user.familyRestrictions}
            />
          </div>
        </section>
      )}

      {!isSelf && canDisable && (
        <section className="asset-panel detail-card" aria-labelledby="status-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="status-heading">Status Akun</h2>
            <p>
              Nonaktifkan akun untuk mencabut akses tanpa menghapus histori. Semua
              sesi aktif akan dicabut.
            </p>
          </div>
          <div className="detail-card-section">
            <StatusActions userId={user.id} status={status} />
          </div>
        </section>
      )}

      {!isSelf && (canDisable || canRevokeSessions) && (
        <section className="asset-panel detail-card" aria-labelledby="security-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="security-heading">Keamanan Akun</h2>
            <p>
              Reset password admin membuat password sementara baru dan mencabut
              semua sesi. Password tidak pernah ditulis ke audit log.
            </p>
          </div>
          <div className="detail-card-section">
            <SecurityActions userId={user.id} username={user.username} />
          </div>
        </section>
      )}

      {canViewAudit && (
        <section className="asset-panel detail-card" aria-labelledby="audit-heading">
          <div className="detail-card-header detail-card-section">
            <h2 id="audit-heading">Log Audit User</h2>
            <p>
              Riwayat perubahan akun ini (sebagai target maupun aktor).{" "}
              <Link href={`/users/audit?entityType=User`} className="table-action">
                Lihat semua
              </Link>
            </p>
          </div>
          {audit && audit.ok ? (
            <AuditLogTable logs={audit.logs} />
          ) : (
            <div className="empty-state">
              <strong>Tidak dapat memuat audit log</strong>
              <p>Periksa izin atau coba lagi nanti.</p>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
