import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  GLOBAL_SCOPE_ROLES,
  isRoleCode,
  ROLE_NAMES,
  ROLES,
} from "@/lib/authorization/permissions";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { ACCOUNT_STATUS_META, deriveAccountStatus } from "@/lib/users/status";
import {
  parseUserListFilters,
  userFiltersToSearchParams,
  userListWhere,
  userScopeWhere,
  type UserSortField,
} from "@/lib/users/where";
import { listUsers } from "@/services/user.service";

const numberFormat = new Intl.NumberFormat("id-ID");
const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
});

type UsersPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function SortLink({
  field,
  label,
  current,
}: {
  field: UserSortField;
  label: string;
  current: URLSearchParams;
}) {
  const activeField = current.get("sort") === field;
  const currentOrder = current.get("order") === "desc" ? "desc" : "asc";
  const next = new URLSearchParams(current);
  next.delete("page");
  next.set("sort", field);
  next.set(
    "order",
    activeField && currentOrder === "asc" ? "desc" : "asc",
  );
  const ariaSort = activeField
    ? currentOrder === "asc"
      ? "ascending"
      : "descending"
    : "none";
  return (
    <th scope="col" aria-sort={ariaSort}>
      <Link href={`/users?${next.toString()}`} className="table-action">
        {label}
        {activeField ? (currentOrder === "asc" ? " ↑" : " ↓") : ""}
      </Link>
    </th>
  );
}

export default async function UsersPage({ searchParams }: UsersPageProps) {
  const auth = await requirePageAuth();
  const raw = await searchParams;
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) urlParams.set(key, first);
  }

  const parsed = parseUserListFilters(urlParams);
  const filters = parsed.filters;
  const now = new Date();
  const [list, totalCount, activeCount, lockedCount, inactiveCount, buildings] =
    await Promise.all([
      listUsers(auth, filters),
      prisma.user.count({ where: userScopeWhere(auth) }),
      prisma.user.count({
        where: userListWhere(auth, { status: "ACTIVE" }, now),
      }),
      prisma.user.count({
        where: userListWhere(auth, { status: "LOCKED" }, now),
      }),
      prisma.user.count({
        where: userListWhere(auth, { status: "INACTIVE" }, now),
      }),
      prisma.building.findMany({
        where: {
          status: true,
          ...(auth.globalBuildingScope
            ? {}
            : { id: { in: auth.buildingIds } }),
        },
        orderBy: { buildingName: "asc" },
        select: { id: true, buildingName: true },
      }),
    ]);

  const users = list.ok ? list.users : [];
  const total = list.ok ? list.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, totalPages);
  const from = total === 0 ? 0 : (page - 1) * filters.pageSize + 1;
  const to = Math.min(page * filters.pageSize, total);
  const hasFilters = Boolean(
    filters.q || filters.role || filters.status || filters.buildingId,
  );

  const roleOptions = ROLES.map((code) => ({
    code,
    name: ROLE_NAMES[code],
  }));

  function pageHref(target: number) {
    const next = userFiltersToSearchParams(filters);
    next.set("page", String(target));
    return `/users?${next.toString()}`;
  }

  return (
    <main id="main-content" className="asset-page">
      <div className="page-heading">
        <div>
          <h1>User Management</h1>
          <p>Kelola akun, role, dan scope akses pengguna Engineer.PU CMMS.</p>
        </div>
        <div className="user-toolbar-actions">
          <Link href="/users/roles" className="secondary-button">
            Matriks Izin
          </Link>
          {hasPermission(auth, "audit.view") && (
            <Link href="/users/audit" className="secondary-button">
              Audit Log
            </Link>
          )}
          {hasPermission(auth, "user.create") && (
            <Link href="/users/new" className="primary-button">
              + Tambah User
            </Link>
          )}
        </div>
      </div>

      <div className="kpi-grid" aria-label="Ringkasan user">
        <div className="kpi-card">
          <span>Total User</span>
          <strong>{numberFormat.format(totalCount)}</strong>
          <small>Dalam scope akses</small>
        </div>
        <div className="kpi-card">
          <span>Aktif</span>
          <strong>{numberFormat.format(activeCount)}</strong>
          <small>Dapat login</small>
        </div>
        <div className="kpi-card">
          <span>Terkunci</span>
          <strong>{numberFormat.format(lockedCount)}</strong>
          <small>Perlu dibuka admin</small>
        </div>
        <div className="kpi-card">
          <span>Nonaktif</span>
          <strong>{numberFormat.format(inactiveCount)}</strong>
          <small>Histori tetap tersimpan</small>
        </div>
      </div>

      {parsed.invalid && (
        <div className="alert alert-error" role="alert">
          Sebagian parameter filter tidak valid dan diabaikan.
        </div>
      )}
      {!list.ok && (
        <div className="alert alert-error" role="alert">
          Gagal memuat daftar user ({list.code}).
        </div>
      )}

      <section className="asset-panel" aria-labelledby="user-list-heading">
        <div className="asset-toolbar">
          <div>
            <h2 id="user-list-heading">Daftar User</h2>
            <p aria-live="polite">
              {total === 0
                ? hasFilters
                  ? "Tidak ada user yang cocok dengan filter."
                  : "Belum ada user dalam scope akses."
                : `Menampilkan ${numberFormat.format(from)}–${numberFormat.format(to)} dari ${numberFormat.format(total)} user`}
            </p>
          </div>
        </div>

        <form
          className="asset-filters"
          action="/users"
          method="get"
          role="search"
          aria-label="Filter user"
        >
          <input type="hidden" name="sort" value={filters.sort} />
          <input type="hidden" name="order" value={filters.order} />
          <div className="filter-field filter-search">
            <label htmlFor="user-q">Cari user</label>
            <input
              id="user-q"
              className="asset-search"
              name="q"
              type="search"
              defaultValue={filters.q ?? ""}
              placeholder="NIP, nama, email, atau username"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="filter-field">
            <label htmlFor="user-role">Role</label>
            <select
              id="user-role"
              name="role"
              defaultValue={filters.role ?? ""}
            >
              <option value="">Semua role</option>
              {roleOptions.map((role) => (
                <option key={role.code} value={role.code}>
                  {role.name}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="user-status">Status</label>
            <select
              id="user-status"
              name="status"
              defaultValue={filters.status ?? ""}
            >
              <option value="">Semua status</option>
              {Object.entries(ACCOUNT_STATUS_META).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="user-building">Gedung</label>
            <select
              id="user-building"
              name="buildingId"
              defaultValue={filters.buildingId ? String(filters.buildingId) : ""}
            >
              <option value="">Semua gedung</option>
              {buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.buildingName}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="user-page-size">Per halaman</label>
            <select
              id="user-page-size"
              name="pageSize"
              defaultValue={String(filters.pageSize)}
            >
              {[20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-actions">
            <button type="submit" className="primary-button">
              Terapkan
            </button>
            <Link href="/users" className="secondary-button">
              Reset
            </Link>
          </div>
        </form>

        <div
          className="asset-table-wrapper"
          tabIndex={0}
          role="region"
          aria-label="Tabel daftar user"
        >
          <table className="asset-table">
            <caption className="sr-only">Daftar user</caption>
            <thead>
              <tr>
                <SortLink
                  field="employeeCode"
                  label="NIP"
                  current={urlParams}
                />
                <SortLink field="name" label="Nama" current={urlParams} />
                <SortLink field="email" label="Email" current={urlParams} />
                <SortLink field="role" label="Role" current={urlParams} />
                <th scope="col">Gedung / Scope</th>
                <SortLink field="status" label="Status" current={urlParams} />
                <SortLink
                  field="lastLoginAt"
                  label="Login Terakhir"
                  current={urlParams}
                />
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const status = deriveAccountStatus(user, now);
                const statusMeta = ACCOUNT_STATUS_META[status];
                const roleGlobal =
                  isRoleCode(user.role.code) &&
                  GLOBAL_SCOPE_ROLES.includes(user.role.code);
                return (
                  <tr key={user.id}>
                    <td>
                      <Link href={`/users/${user.id}`} className="asset-link">
                        <strong>{user.employeeCode}</strong>
                      </Link>
                    </td>
                    <td>
                      <Link href={`/users/${user.id}`} className="asset-link">
                        <span className="asset-name">{user.name}</span>
                        <small>@{user.username}</small>
                      </Link>
                    </td>
                    <td>{user.email}</td>
                    <td>
                      <div>{user.role.name}</div>
                      <small>{user.role.code}</small>
                    </td>
                    <td>
                      {roleGlobal ? (
                        <span className="chip">Global</span>
                      ) : user.buildings.length > 0 ? (
                        <div className="user-scope-list">
                          {user.buildings.map((building) => (
                            <span
                              key={building.id}
                              className="chip"
                              title={building.name}
                            >
                              {building.code}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span>—</span>
                      )}
                    </td>
                    <td>
                      <span className={`status-badge ${statusMeta.className}`}>
                        {statusMeta.label}
                      </span>
                    </td>
                    <td>
                      {user.lastLoginAt
                        ? dateTimeFormat.format(user.lastLoginAt)
                        : "Belum pernah"}
                    </td>
                    <td>
                      <Link
                        href={`/users/${user.id}`}
                        className="table-action"
                        aria-label={`Lihat detail ${user.name}`}
                      >
                        Lihat
                      </Link>
                    </td>
                  </tr>
                );
              })}

              {users.length === 0 && (
                <tr>
                  <td colSpan={8}>
                    <div className="empty-state">
                      <strong>
                        {hasFilters
                          ? "Tidak ada user yang cocok"
                          : "Belum ada user"}
                      </strong>
                      <p>
                        {hasFilters
                          ? "Coba ubah kata kunci atau reset filter untuk melihat semua user dalam scope Anda."
                          : "Tambahkan user untuk mulai mengelola akses CMMS."}
                      </p>
                      {hasFilters && (
                        <Link href="/users" className="secondary-button">
                          Reset filter
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <nav className="pagination" aria-label="Paginasi daftar user">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} rel="prev">
                ← Sebelumnya
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                ← Sebelumnya
              </span>
            )}
            <span>
              Halaman {page} dari {totalPages}
            </span>
            {page < totalPages ? (
              <Link href={pageHref(page + 1)} rel="next">
                Berikutnya →
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                Berikutnya →
              </span>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
