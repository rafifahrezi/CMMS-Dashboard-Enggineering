import type { ReactNode } from "react";
import AppShell from "@/app/components/app-shell";
import { requirePageAuth } from "@/lib/auth/page-guard";
import "./wr.css";

export const dynamic = "force-dynamic";

export default async function WorkRequestLayout({ children }: { children: ReactNode }) {
  const auth = await requirePageAuth();
  return (
    <AppShell auth={auth} activeHref="/work-request">
      {children}
    </AppShell>
  );
}
