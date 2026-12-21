"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type ApiResult = {
  ok: boolean;
  error?: string;
  message?: string;
  data: Record<string, unknown>;
};

const ERROR_LABELS: Record<string, string> = {
  NETWORK_ERROR: "Gagal menghubungi server.",
  INVALID_INPUT: "Input tidak valid.",
  WEAK_PASSWORD: "Password tidak memenuhi kebijakan keamanan.",
  INVALID_CREDENTIALS: "Password saat ini salah.",
  UNAUTHENTICATED: "Sesi Anda telah berakhir. Silakan login kembali.",
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  NOT_FOUND: "Data tidak ditemukan.",
};

async function api(
  url: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  try {
    const response = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json: unknown = await response.json().catch(() => null);
    const data =
      json && typeof json === "object" && !Array.isArray(json)
        ? (json as Record<string, unknown>)
        : {};
    if (!response.ok) {
      return {
        ok: false,
        error: typeof data.error === "string" ? data.error : "ERROR",
        message: typeof data.message === "string" ? data.message : undefined,
        data,
      };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: "NETWORK_ERROR", data: {} };
  }
}

function errorText(result: ApiResult): string {
  if (result.error && ERROR_LABELS[result.error]) {
    return result.message
      ? `${ERROR_LABELS[result.error]} (${result.message})`
      : ERROR_LABELS[result.error];
  }
  return result.message ?? "Terjadi kesalahan. Silakan coba lagi.";
}

export function OwnProfileForm({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    setError(null);
    const result = await api("/api/auth/me", "PATCH", { name: name.trim() });
    setPending(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    setMessage("Nama profil berhasil diperbarui.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} aria-label="Form ubah nama profil">
      {message && (
        <div className="alert alert-success" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-field">
        <label htmlFor="own-name">Nama lengkap</label>
        <input
          id="own-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={100}
        />
        <small>Email, username, role, dan status hanya dapat diubah oleh Admin.</small>
      </div>
      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Menyimpan..." : "Simpan nama"}
        </button>
      </div>
    </form>
  );
}

export function ChangePasswordForm() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi password baru tidak cocok.");
      return;
    }
    setPending(true);
    const result = await api("/api/auth/password/change", "POST", {
      currentPassword,
      newPassword,
    });
    setPending(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setMessage("Password berhasil diubah. Sesi lain telah dicabut.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} aria-label="Form ganti password">
      {message && (
        <div className="alert alert-success" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-grid">
        <div className="form-field form-field-full">
          <label htmlFor="current-password">Password saat ini</label>
          <input
            id="current-password"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
            maxLength={256}
            autoComplete="current-password"
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-password">Password baru</label>
          <input
            id="new-password"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
            maxLength={128}
            autoComplete="new-password"
          />
          <small>Minimal 12 karakter.</small>
        </div>
        <div className="form-field">
          <label htmlFor="confirm-password">Konfirmasi password baru</label>
          <input
            id="confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
            maxLength={128}
            autoComplete="new-password"
          />
        </div>
      </div>
      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Menyimpan..." : "Ganti password"}
        </button>
      </div>
    </form>
  );
}

export type OwnSession = {
  id: number;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
};

export function SessionsPanel({ sessions }: { sessions: OwnSession[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function revoke(session: OwnSession) {
    const confirmation = session.current
      ? "Cabut sesi ini? Anda akan keluar dari akun."
      : "Cabut sesi ini?";
    if (!window.confirm(confirmation)) return;
    setPendingId(session.id);
    setError(null);
    setMessage(null);
    const result = await api(`/api/auth/sessions/${session.id}`, "DELETE");
    setPendingId(null);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    if (session.current) {
      router.replace("/login");
      router.refresh();
      return;
    }
    setMessage("Sesi berhasil dicabut.");
    router.refresh();
  }

  const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div>
      {message && (
        <div className="alert alert-success" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {sessions.length === 0 ? (
        <div className="empty-state">
          <strong>Tidak ada sesi aktif</strong>
        </div>
      ) : (
        <div className="asset-table-wrapper" tabIndex={0} role="region" aria-label="Tabel sesi aktif">
          <table className="asset-table table-wrap-normal">
            <caption className="sr-only">Sesi aktif</caption>
            <thead>
              <tr>
                <th scope="col">Perangkat / IP</th>
                <th scope="col">Dibuat</th>
                <th scope="col">Aktivitas terakhir</th>
                <th scope="col">Kedaluwarsa</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>
                    <strong>{session.current ? "Sesi ini" : `Sesi #${session.id}`}</strong>
                    <small>{session.ipAddress ?? "IP tidak tersedia"}</small>
                    {session.userAgent ? <small>{session.userAgent}</small> : null}
                  </td>
                  <td>{dateTimeFormat.format(new Date(session.createdAt))}</td>
                  <td>{dateTimeFormat.format(new Date(session.lastSeenAt))}</td>
                  <td>{dateTimeFormat.format(new Date(session.expiresAt))}</td>
                  <td>
                    <button
                      type="button"
                      className="danger-button"
                      disabled={pendingId !== null}
                      onClick={() => revoke(session)}
                    >
                      {pendingId === session.id ? "Memproses..." : "Cabut"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
