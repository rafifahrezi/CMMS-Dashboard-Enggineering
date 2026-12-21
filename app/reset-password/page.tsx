"use client";

import { useActionState, useState } from "react";
import "../login/login.css";

type State =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "success" };

async function submit(
  _prev: State,
  formData: FormData,
): Promise<State> {
  try {
    const response = await fetch("/api/auth/password/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: String(formData.get("token") ?? ""),
        newPassword: String(formData.get("newPassword") ?? ""),
      }),
    });
    const data: unknown = await response.json();
    if (!response.ok) {
      const message =
        typeof data === "object" && data !== null && "message" in data
          ? String(data.message)
          : "Token tidak valid atau sudah kedaluwarsa";
      return { status: "error", message };
    }
    return { status: "success" };
  } catch {
    return { status: "error", message: "Gagal menghubungi server" };
  }
}

export default function ResetPasswordPage() {
  const [state, formAction, pending] = useActionState(submit, {
    status: "idle",
  } as State);
  const [token, setToken] = useState("");

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <section className="auth-form">
          {state.status === "success" ? (
            <>
              <h1>Password Diubah</h1>
              <p className="auth-subtitle">
                Semua sesi lama telah dicabut. Silakan masuk dengan password baru.
              </p>
              <a
                className="auth-primary"
                href="/login"
                style={{ display: "block", textAlign: "center" }}
              >
                Ke Halaman Login
              </a>
            </>
          ) : (
            <>
              <h1>Reset Password</h1>
              <p className="auth-subtitle">
                Masukkan token reset dan password baru (minimal 12 karakter).
              </p>
              <form action={formAction}>
                <label className="auth-field">
                  <span>Reset token</span>
                  <input
                    type="text"
                    name="token"
                    required
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    placeholder="Tempel token reset"
                  />
                </label>
                <label className="auth-field">
                  <span>Password baru</span>
                  <input
                    type="password"
                    name="newPassword"
                    autoComplete="new-password"
                    required
                    placeholder="••••••••••••"
                  />
                </label>
                {state.status === "error" && (
                  <p className="auth-error">{state.message}</p>
                )}
                <button type="submit" className="auth-primary" disabled={pending}>
                  {pending ? "Menyimpan..." : "Reset Password"}
                </button>
              </form>
            </>
          )}
        </section>
        <aside className="auth-aside">
          <div className="brand-mark">◇</div>
          <h2>Engineer.PU CMMS</h2>
          <p>Reset password aman dengan token sekali pakai.</p>
        </aside>
      </div>
    </main>
  );
}