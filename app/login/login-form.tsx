"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import "./login.css";

type LoginState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "mfa"; setupRequired: boolean }
  | { status: "success" };

type MfaState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "ok"; recoveryCodes?: string[] }
  | { status: "done" };

async function loginAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const payload = {
    identifier: String(formData.get("identifier") ?? ""),
    password: String(formData.get("password") ?? ""),
    rememberMe: formData.get("rememberMe") === "on",
  };
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.status === 429) {
      const retry = response.headers.get("Retry-After") ?? "60";
      return {
        status: "error",
        message: `Terlalu banyak percobaan. Coba lagi dalam ${retry} detik.`,
      };
    }
    const data: unknown = await response.json();
    if (!response.ok) {
      return { status: "error", message: "Email/username atau password salah" };
    }
    if (
      typeof data === "object" &&
      data !== null &&
      "status" in data &&
      data.status === "mfa_required"
    ) {
      return {
        status: "mfa",
        setupRequired:
          "setupRequired" in data ? Boolean(data.setupRequired) : false,
      };
    }
    return { status: "success" };
  } catch {
    return { status: "error", message: "Gagal menghubungi server" };
  }
}

async function mfaAction(
  _prev: MfaState,
  formData: FormData,
): Promise<MfaState> {
  try {
    const response = await fetch("/api/auth/mfa/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: String(formData.get("code") ?? "") }),
    });
    const data: unknown = await response.json();
    if (!response.ok) {
      const message =
        response.status === 429
          ? "Terlalu banyak percobaan MFA. Coba lagi nanti."
          : "Kode MFA tidak valid";
      return { status: "error", message };
    }
    if (
      typeof data === "object" &&
      data !== null &&
      "recoveryCodes" in data &&
      Array.isArray(data.recoveryCodes)
    ) {
      return {
        status: "ok",
        recoveryCodes: data.recoveryCodes as string[],
      };
    }
    return { status: "done" };
  } catch {
    return { status: "error", message: "Gagal menghubungi server" };
  }
}

export default function LoginForm({
  next,
  reason,
}: {
  next: string;
  reason: "expired" | null;
}) {
  const router = useRouter();
  const [loginState, loginFormAction, loginPending] = useActionState(
    loginAction,
    { status: "idle" } as LoginState,
  );
  const [mfaState, mfaFormAction, mfaPending] = useActionState(mfaAction, {
    status: "idle",
  } as MfaState);
  const [view, setView] = useState<"login" | "forgot">("login");
  const [setup, setSetup] = useState<{
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  useEffect(() => {
    if (loginState.status === "success" || mfaState.status === "done") {
      router.replace(next);
      router.refresh();
    }
  }, [loginState.status, mfaState.status, next, router]);

  async function beginMfaSetup() {
    setSetupError(null);
    const response = await fetch("/api/auth/mfa/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data: unknown = await response.json();
    if (!response.ok) {
      setSetupError("Gagal memulai setup MFA");
      return;
    }
    if (
      typeof data === "object" &&
      data !== null &&
      "secret" in data &&
      "otpauthUri" in data
    ) {
      setSetup({
        secret: String(data.secret),
        otpauthUri: String(data.otpauthUri),
      });
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-card">
        <section className="auth-form">
          {loginState.status === "mfa" ? (
            <MfaStep
              setupRequired={loginState.setupRequired}
              setup={setup}
              setupError={setupError}
              mfaState={mfaState}
              mfaFormAction={mfaFormAction}
              mfaPending={mfaPending}
              onBeginSetup={beginMfaSetup}
            />
          ) : view === "login" ? (
            <>
              <h1>Sign In</h1>
              <p className="auth-subtitle">
                Masuk ke Engineer.PU CMMS dengan akun terdaftar.
              </p>
              {reason === "expired" && (
                <p className="auth-note" role="status">
                  Sesi Anda berakhir, silakan masuk lagi.
                </p>
              )}
              <form action={loginFormAction}>
                <label className="auth-field">
                  <span>Email / Username</span>
                  <input
                    type="text"
                    name="identifier"
                    autoComplete="username"
                    required
                    placeholder="nama@perusahaan.id"
                  />
                </label>
                <label className="auth-field">
                  <span>Password</span>
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    required
                    placeholder="••••••••••••"
                  />
                </label>
                <div className="auth-row">
                  <label>
                    <input type="checkbox" name="rememberMe" /> Remember me
                  </label>
                  <button
                    type="button"
                    className="auth-link"
                    onClick={() => setView("forgot")}
                  >
                    Lupa password?
                  </button>
                </div>
                {loginState.status === "error" && (
                  <p className="auth-error">{loginState.message}</p>
                )}
                <button
                  type="submit"
                  className="auth-primary"
                  disabled={loginPending}
                >
                  {loginPending ? "Memproses..." : "Sign In"}
                </button>
              </form>
              <div className="auth-note">
                Hanya pengguna terdaftar yang boleh mengakses sistem. Semua
                percobaan login dicatat.
              </div>
            </>
          ) : (
            <ForgotPasswordForm onBack={() => setView("login")} />
          )}
        </section>

        <aside className="auth-aside">
          <div className="brand-mark">◇</div>
          <h2>Engineer.PU CMMS</h2>
          <p>
            Maintenance Management Center — kelola asset, preventive maintenance,
            work order, dan histori pekerjaan dalam satu sistem.
          </p>
          <ul>
            <li>Asset &amp; master lokasi 8 gedung</li>
            <li>Work request dan work order terpusat</li>
            <li>Akses berbasis role dan scope gedung</li>
          </ul>
        </aside>
      </div>
    </main>
  );
}

function MfaStep({
  setupRequired,
  setup,
  setupError,
  mfaState,
  mfaFormAction,
  mfaPending,
  onBeginSetup,
}: {
  setupRequired: boolean;
  setup: { secret: string; otpauthUri: string } | null;
  setupError: string | null;
  mfaState: MfaState;
  mfaFormAction: (formData: FormData) => void;
  mfaPending: boolean;
  onBeginSetup: () => void;
}) {
  if (mfaState.status === "ok" && mfaState.recoveryCodes) {
    return (
      <>
        <h1>MFA Aktif</h1>
        <p className="auth-subtitle">
          Simpan recovery code berikut di tempat aman. Kode hanya ditampilkan
          sekali.
        </p>
        <code className="auth-secret">
          {mfaState.recoveryCodes.join("  ")}
        </code>
        <Link
          className="auth-primary"
          href="/"
          style={{ display: "block", textAlign: "center" }}
        >
          Lanjut ke Dashboard
        </Link>
      </>
    );
  }

  if (setupRequired && !setup) {
    return (
      <>
        <h1>Verifikasi MFA</h1>
        <p className="auth-subtitle">
          Akun Anda wajib memakai MFA. Mulai setup untuk mendapatkan secret TOTP.
        </p>
        <button type="button" className="auth-primary" onClick={onBeginSetup}>
          Mulai Setup MFA
        </button>
        {setupError && <p className="auth-error">{setupError}</p>}
      </>
    );
  }

  return (
    <>
      <h1>{setup ? "Aktifkan MFA" : "Verifikasi MFA"}</h1>
      <p className="auth-subtitle">
        {setup
          ? "Tambahkan secret ke aplikasi autentikator, lalu masukkan kode 6 digit."
          : "Masukkan 6 digit kode dari aplikasi autentikator atau recovery code."}
      </p>
      {setup && <code className="auth-secret">{setup.secret}</code>}
      <form action={mfaFormAction}>
        <label className="auth-field">
          <span>Kode verifikasi</span>
          <input
            type="text"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={32}
            required
            className="auth-otp"
            placeholder="123456"
          />
        </label>
        {mfaState.status === "error" && (
          <p className="auth-error">{mfaState.message}</p>
        )}
        <button type="submit" className="auth-primary" disabled={mfaPending}>
          {mfaPending ? "Memverifikasi..." : setup ? "Aktifkan MFA" : "Verifikasi"}
        </button>
      </form>
    </>
  );
}

function ForgotPasswordForm({ onBack }: { onBack: () => void }) {
  const [state, setState] = useState<"idle" | "loading" | "sent" | "error">(
    "idle",
  );
  const [message, setMessage] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState("loading");
    const form = event.currentTarget;
    const identifier = (form.elements.namedItem("identifier") as HTMLInputElement)
      .value;
    try {
      const response = await fetch("/api/auth/password/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        setState("error");
        setMessage("Permintaan reset gagal");
        return;
      }
      setState("sent");
      const devToken =
        typeof data === "object" &&
        data !== null &&
        "devResetToken" in data &&
        data.devResetToken
          ? String(data.devResetToken)
          : null;
      setMessage(
        devToken
          ? `Token reset (mode dev): ${devToken}`
          : "Jika akun ditemukan, instruksi reset telah dikirim.",
      );
    } catch {
      setState("error");
      setMessage("Gagal menghubungi server");
    }
  }

  return (
    <>
      <h1>Forgot Password</h1>
      <p className="auth-subtitle">
        Masukkan email/username. Respons selalu sama untuk mencegah enumerasi
        akun.
      </p>
      <form onSubmit={submit}>
        <label className="auth-field">
          <span>Email / Username</span>
          <input
            type="text"
            name="identifier"
            required
            placeholder="nama@perusahaan.id"
          />
        </label>
        {state !== "idle" && state !== "loading" && (
          <p className={state === "error" ? "auth-error" : "auth-note"}>
            {message}
          </p>
        )}
        <button
          type="submit"
          className="auth-primary"
          disabled={state === "loading"}
        >
          {state === "loading" ? "Mengirim..." : "Kirim"}
        </button>
        <button type="button" className="auth-back" onClick={onBack}>
          ← Kembali
        </button>
      </form>
    </>
  );
}