import { readSessionCookie } from "@/lib/auth/cookies";
import { resolveAuthContextFromToken } from "@/lib/auth/session";
import type { AuthContext } from "@/lib/types/auth";

/** Server-side auth context from the HttpOnly session cookie. */
export async function getAuthContext(): Promise<AuthContext | null> {
  const token = await readSessionCookie();
  if (!token) return null;
  return resolveAuthContextFromToken(token);
}
