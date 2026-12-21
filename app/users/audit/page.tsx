import Link from "next/link";
import { redirect } from "next/navigation";
import AccessDenied from "@/app/components/access-denied";
import { AuditLogTable } from "@/app/users/user-actions";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/authorization/access-control";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { listAuditLogs } from "@/services/user.service";

type AuditPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const numberFormat = new Intl.NumberFormat("id-ID");

export default async function UserAuditPage({ searchParams }: AuditPageProps) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "user.view")) redirect("/profile");
  if (!hasPermission(auth, "audit.view")) {
    return <AccessDenied message="Anda tidak memiliki izin untuk melihat audit log." />;
  }

  const raw = await searchParams;
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) urlParams.set(key, first);
  }

  const action = urlParams.get("action")?.trim() || undefined;
  const entityType = urlParams.get("entityType")?.trim() || undefined;
  const actorRaw = urlParams.get("actorUserId");
  const actorUserId =
    actorRaw && Number.isInteger(Number.parseInt(actorRaw, 10))
      ? Number.parseInt(actorRaw, 10)
      : undefined;
  const fromRaw = urlParams.get("from");
  const toRaw = urlParams.get("to");
  const dateFrom = fromRaw ? new Date(`${fromRaw}T00:00:00.000Z`) : undefined;
  const dateTo = toRaw ? new Date(`${toRaw}T23:59:59.999Z`) : undefined;
  const pageRaw = Number.parseInt(urlParams.get("page") ?? "1", 10);
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const pageSize = 20;

  const [logs, actors] = await Promise.all([
    listAuditLogs(auth, {
      action,
      entityType,
      actorUserId,
      from: dateFrom && Number.isFinite(dateFrom.getTime()) ? dateFrom : undefined,
      to: dateTo && Number.isFinite(dateTo.getTime()) ? dateTo : undefined,
      page,
      pageSize,
    }),
    prisma.user.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
      take: 500,
    }),
  ]);

  const rows = logs.ok ? logs.logs : [];
  const total = logs.ok ? logs.total : 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rangeFrom = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeTo = Math.min(safePage * pageSize, total);

  function pageHref(target: number) {
    const next = new URLSearchParams(urlParams);
    next.set("page", String(target));
    return `/users/audit?${next.toString()}`;
  }

  return (
    <main id="main-content" className="asset-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Dashboard</Link> / <Link href="/users">User Management</Link>{" "}
        / <span aria-current="page">Audit Log</span>
      </nav>

      <div className="page-heading">
        <div>
          <h1>Audit Log</h1>
          <p>Jejak audit append-only untuk user, role, scope, dan keamanan akun.</p>
        </div>
      </div>

      {!logs.ok && (
        <div className="alert alert-error" role="alert">
          Gagal memuat audit log ({logs.code}). Pastikan rentang tanggal tidak
          melebihi 90 hari.
        </div>
      )}

      <section className="asset-panel" aria-labelledby="audit-list-heading">
        <div className="asset-toolbar">
          <div>
            <h2 id="audit-list-heading">Audit Log</h2>
            <p aria-live="polite">
              {total === 0
                ? "Tidak ada catatan audit yang cocok."
                : `Menampilkan ${numberFormat.format(rangeFrom)}–${numberFormat.format(rangeTo)} dari ${numberFormat.format(total)} catatan`}
            </p>
          </div>
        </div>

        <form
          className="asset-filters audit-filter-grid"
          action="/users/audit"
          method="get"
          aria-label="Filter audit log"
        >
          <div className="filter-field">
            <label htmlFor="audit-actor">Aktor</label>
            <select
              id="audit-actor"
              name="actorUserId"
              defaultValue={actorUserId ? String(actorUserId) : ""}
            >
              <option value="">Semua aktor</option>
              {actors.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="audit-action">Aksi</label>
            <input
              id="audit-action"
              name="action"
              type="search"
              defaultValue={action ?? ""}
              placeholder="mis. user.create"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="audit-entity">Tipe entitas</label>
            <input
              id="audit-entity"
              name="entityType"
              type="search"
              defaultValue={entityType ?? ""}
              placeholder="mis. User"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="audit-from">Dari tanggal</label>
            <input
              id="audit-from"
              name="from"
              type="date"
              defaultValue={fromRaw ?? ""}
            />
          </div>
          <div className="filter-field">
            <label htmlFor="audit-to">Sampai tanggal</label>
            <input
              id="audit-to"
              name="to"
              type="date"
              defaultValue={toRaw ?? ""}
            />
          </div>
          <div className="filter-actions">
            <button type="submit" className="primary-button">
              Terapkan
            </button>
            <Link href="/users/audit" className="secondary-button">
              Reset
            </Link>
          </div>
        </form>

        <AuditLogTable logs={rows} />

        {totalPages > 1 && (
          <nav className="pagination" aria-label="Paginasi audit log">
            {safePage > 1 ? (
              <Link href={pageHref(safePage - 1)} rel="prev">
                ← Sebelumnya
              </Link>
            ) : (
              <span className="pagination-disabled" aria-disabled="true">
                ← Sebelumnya
              </span>
            )}
            <span>
              Halaman {safePage} dari {totalPages}
            </span>
            {safePage < totalPages ? (
              <Link href={pageHref(safePage + 1)} rel="next">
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
