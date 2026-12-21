import Link from "next/link";
import { redirect } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import {
  ROLE_NAMES,
  ROLES,
  type RoleCode,
} from "@/lib/authorization/permissions";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { CreateUserForm } from "@/app/users/user-actions";

export default async function NewUserPage() {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "user.view")) redirect("/profile");
  if (!hasPermission(auth, "user.create")) {
    return <AccessDenied message="Anda tidak memiliki izin untuk membuat user baru." />;
  }

  const [buildings, families] = await Promise.all([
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
    prisma.equipmentType.findMany({
      where: { isActive: true, equipmentFamily: { not: "" } },
      distinct: ["equipmentFamily"],
      orderBy: { equipmentFamily: "asc" },
      select: { equipmentFamily: true },
    }),
  ]);

  const roles = ROLES.map((code: RoleCode) => ({
    code,
    name: ROLE_NAMES[code],
  }));

  return (
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> / <Link href="/users">User Management</Link>{" "}
        / <span aria-current="page">Tambah User</span>
      </nav>

      <div className="page-heading">
        <div>
          <h1>Tambah User</h1>
          <p>
            User baru dibuat dengan password sementara yang ditampilkan satu kali
            dan wajib diganti saat login pertama.
          </p>
        </div>
      </div>

      <CreateUserForm
        buildings={buildings.map((building) => ({
          id: building.id,
          name: building.buildingName,
        }))}
        roles={roles}
        familyOptions={families
          .map((family) => family.equipmentFamily)
          .filter((family): family is string => Boolean(family))}
      />
    </main>
  );
}
