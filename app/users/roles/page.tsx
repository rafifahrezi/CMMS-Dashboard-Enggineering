import Link from "next/link";
import { redirect } from "next/navigation";
import { getRolePermissionMatrix } from "@/services/user.service";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { hasPermission } from "@/lib/authorization/access-control";

export default async function RolesPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "user.view")) redirect("/profile");
  const matrix = await getRolePermissionMatrix(auth);
  const roles = matrix.ok ? matrix.roles : [];
  const permissionCodes = [
    ...new Set(roles.flatMap((role) => role.permissions)),
  ].sort();

  return (
      <main id="main-content" className="asset-page">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Dashboard</Link> / <Link href="/users">User Management</Link>{" "}
          / <span aria-current="page">Matriks Izin</span>
        </nav>

        <div className="page-heading">
          <div>
            <h1>Matriks Izin Role</h1>
            <p>Daftar role bawaan dan permission yang dimiliki masing-masing.</p>
          </div>
          <Link href="/users" className="secondary-button">
            Kembali ke daftar
          </Link>
        </div>

        <section className="asset-panel" aria-labelledby="matrix-heading">
          <h2 id="matrix-heading" className="sr-only">
            Matriks Izin Role
          </h2>
          <div
            className="asset-table-wrapper"
            tabIndex={0}
            role="region"
            aria-label="Tabel matriks izin role"
          >
            <table className="asset-table users-permission-table">
              <caption className="sr-only">Matriks izin role</caption>
              <thead>
                <tr>
                  <th scope="col">Permission</th>
                  {roles.map((role) => (
                    <th key={role.code} scope="col">
                      {role.name} ({role.code})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {permissionCodes.length > 0 &&
                  permissionCodes.map((permission) => (
                    <tr key={permission}>
                      <td>
                        <strong>{permission}</strong>
                      </td>
                      {roles.map((role) => (
                        <td key={`${role.code}-${permission}`}>
                          {role.permissions.includes(permission) ? "✓" : "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                {roles.length === 0 && (
                  <tr>
                    <td colSpan={2}>
                      <div className="empty-state">
                        <strong>Role tidak tersedia</strong>
                        <p>Jalankan seed database terlebih dahulu.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
  );
}
