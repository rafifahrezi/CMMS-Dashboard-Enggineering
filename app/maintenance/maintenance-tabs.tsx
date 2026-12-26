"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/maintenance", label: "Overview", exact: true },
  { href: "/maintenance/plans", label: "Plans" },
  { href: "/maintenance/schedules", label: "Schedules" },
  { href: "/maintenance/calendar", label: "Calendar" },
  { href: "/maintenance/templates", label: "Templates" },
  { href: "/maintenance/history", label: "History" },
  { href: "/maintenance/compliance", label: "Compliance" },
];

export default function MaintenanceTabs() {
  const pathname = usePathname();
  return (
    <nav className="maintenance-tabs" aria-label="Navigasi modul Maintenance">
      {TABS.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`maintenance-tab ${active ? "active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
