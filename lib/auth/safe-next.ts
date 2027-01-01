/** Only allow internal relative redirect targets (blocks open redirects). */
export function safeNext(value: string | null | undefined): string {
  if (!value) return "/";
  if (!value.startsWith("/")) return "/";
  if (value.startsWith("//")) return "/";
  if (value.includes("\\")) return "/";
  const path = value.split(/[?#]/)[0] ?? "";
  if (path === "/login" || path.startsWith("/login/")) return "/";
  return value;
}
