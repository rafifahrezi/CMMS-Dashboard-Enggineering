import { cookies } from "next/headers";
import {
  authConfig,
  buildSessionCookieOptions,
} from "@/lib/auth/config";

export async function readSessionCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(authConfig.cookieName)?.value ?? null;
}

export async function setSessionCookie(
  token: string,
  rememberMe: boolean,
): Promise<void> {
  const store = await cookies();
  const maxAge = rememberMe
    ? authConfig.rememberMeDays * 24 * 60 * 60
    : undefined;
  store.set(authConfig.cookieName, token, buildSessionCookieOptions(maxAge));
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(
    authConfig.cookieName,
    "",
    buildSessionCookieOptions(0),
  );
}
