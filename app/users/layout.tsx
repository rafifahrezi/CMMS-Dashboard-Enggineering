import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import AppShell from "@/app/components/app-shell";
import { hasPermission } from "@/lib/authorization/access-control";
import { requirePageAuth } from "@/lib/auth/page-guard";

export const dynamic = "force-dynamic";

export default async function UsersLayout({ children }: { children: ReactNode }) {
  const auth = await requirePageAuth();
  if (!hasPermission(auth, "user.view")) redirect("/profile");
  return (
    <AppShell auth={auth} activeHref="/users">
      {children}
    </AppShell>
  );
}
