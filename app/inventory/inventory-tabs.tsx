"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/inventory", label: "Overview", exact: true },
  { href: "/inventory/parts", label: "Parts" },
  { href: "/inventory/balances", label: "Stock Balances" },
  { href: "/inventory/movements", label: "Movements" },
  { href: "/inventory/opname", label: "Stock Opname" },
  { href: "/inventory/purchase-requests", label: "Purchase Requests" },
  { href: "/inventory/reports", label: "Reports" },
];

export default function InventoryTabs() {
  const pathname = usePathname();
  return (
    <nav className="maintenance-tabs" aria-label="Navigasi modul Inventory">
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
