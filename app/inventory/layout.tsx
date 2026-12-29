import type { ReactNode } from "react";
import AppShell from "@/app/components/app-shell";
import { requirePageAuth } from "@/lib/auth/page-guard";

export const dynamic = "force-dynamic";

export default async function InventoryLayout({ children }: { children: ReactNode }) {
  const auth = await requirePageAuth();
  return (
    <AppShell auth={auth} activeHref="/inventory">
      {children}
    </AppShell>
  );
}
