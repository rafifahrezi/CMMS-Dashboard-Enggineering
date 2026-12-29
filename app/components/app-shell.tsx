import Link from "next/link";
import LogoutButton from "@/app/components/logout-button";
import { hasPermission } from "@/lib/authorization/access-control";
import { ROLE_NAMES } from "@/lib/authorization/permissions";
import type { AuthContext } from "@/lib/types/auth";

type MenuItem = {
  label: string;
  href: string;
  icon: string;
  permission?: string;
  anyOf?: string[];
};

const menu: MenuItem[] = [
  { label: "Dashboard", href: "/", icon: "⌂", permission: "dashboard.view" },
  { label: "Asset Management", href: "/assets", icon: "▣", permission: "asset.view" },
  { label: "Maintenance", href: "/maintenance", icon: "↻", permission: "pm:read" },
  { label: "Work Request", href: "/work-request", icon: "◫", permission: "wr:read" },
  { label: "Work Order", href: "/work-order", icon: "✓", permission: "wo:read" },
  { label: "Inventory", href: "/inventory", icon: "▤", permission: "inv:read" },
  { label: "Report", href: "/report", icon: "▥", permission: "report:read", anyOf: ["report:read-self"] },
  { label: "Master Data", href: "/master-data", icon: "⚙", permission: "master_data.view" },
  { label: "User Management", href: "/users", icon: "♙", permission: "user.view" },
  { label: "Profil Saya", href: "/profile", icon: "◉" },
];

export default function AppShell({
  auth,
  activeHref,
  children,
}: {
  auth: AuthContext;
  activeHref: string;
  children: React.ReactNode;
}) {
  const initials = auth.name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const visibleMenu = menu.filter(
    (item) =>
      !item.permission ||
      hasPermission(auth, item.permission) ||
      Boolean(item.anyOf?.some((code) => hasPermission(auth, code))),
  );

  return (
    <div className="cmms-shell">
      <a className="skip-link" href="#main-content">
        Lewati ke konten utama
      </a>

      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            ◇
          </div>
          <div>
            <strong>CMMS</strong>
            <span>Engineer.PU</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Navigasi utama">
          {visibleMenu.map((item) => {
            const active = item.href === activeHref;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span className="nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer">ⓘ &nbsp; Help &amp; Support</div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="menu-button"
            aria-label="Buka menu navigasi"
          >
            ☰
          </button>

          <form className="global-search-form" action="/assets" method="get" role="search">
            <label htmlFor="global-search" className="sr-only">
              Cari aset
            </label>
            <input
              id="global-search"
              name="q"
              className="global-search"
              type="search"
              placeholder="Search anything..."
              autoComplete="off"
            />
          </form>

          <div className="topbar-user">
            <span aria-hidden="true">♧</span>
            <span className="avatar" aria-hidden="true">
              {initials}
            </span>

            <div>
              <Link href="/profile" className="topbar-user-link">
                <strong>{auth.name}</strong>
              </Link>
              <small>{ROLE_NAMES[auth.role]}</small>
            </div>

            <LogoutButton />
          </div>
        </header>

        {children}
      </section>
    </div>
  );
}
