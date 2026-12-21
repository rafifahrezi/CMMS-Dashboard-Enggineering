import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/context";
import type { AuthContext } from "@/lib/types/auth";

/** Server Component protection: redirects to /login unless session is valid. */
export async function requirePageAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  return ctx;
}
