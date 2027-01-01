import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/context";
import { safeNext } from "@/lib/auth/safe-next";
import type { AuthContext } from "@/lib/types/auth";

/** Server Component protection: redirects to /login unless session is valid. */
export async function requirePageAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    const next = safeNext((await headers()).get("x-next"));
    redirect(`/api/auth/expired?next=${encodeURIComponent(next)}`);
  }
  return ctx;
}
