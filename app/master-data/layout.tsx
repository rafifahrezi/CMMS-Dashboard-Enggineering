import type { ReactNode } from "react";
import AppShell from "@/app/components/app-shell";
import { hasPermission } from "@/lib/authorization/access-control";
import { requirePageAuth } from "@/lib/auth/page-guard";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function MasterDataLayout({
  children,
}: {
  children: ReactNode;
}) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "master_data.view")) redirect("/profile");
  return (
    <AppShell auth={auth} activeHref="/master-data">
      {children}
    </AppShell>
  );
}
