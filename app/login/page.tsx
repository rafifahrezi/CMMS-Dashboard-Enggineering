import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/context";
import { safeNext } from "@/lib/auth/safe-next";
import LoginForm from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const ctx = await getAuthContext();
  if (ctx) redirect(next);
  return (
    <LoginForm
      next={next}
      reason={params.reason === "expired" ? "expired" : null}
    />
  );
}
