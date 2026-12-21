"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RoleCode } from "@/lib/authorization/permissions";

export type BuildingOption = { id: number; name: string };
export type RoleOption = { code: RoleCode; name: string };
export type AuditLogItem = {
  id: number;
  action: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  oldValues: unknown;
  newValues: unknown;
  reason: string | null;
  result: string | null;
  requestId: string | null;
  ipAddress: string | null;
  createdAt: string | Date;
  actor: { id: number; name: string; email: string } | null;
};

type ApiResult = {
  ok: boolean;
  error?: string;
  message?: string;
  data: Record<string, unknown>;
};

const ERROR_LABELS: Record<string, string> = {
  NETWORK_ERROR: "Gagal menghubungi server.",
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  UNAUTHENTICATED: "Sesi Anda telah berakhir. Silakan login kembali.",
  NOT_FOUND: "Data tidak ditemukan atau berada di luar scope akses Anda.",
  DUPLICATE_USER: "NIP, email, atau username sudah digunakan.",
  INVALID_ROLE: "Role tidak valid.",
  ROLE_NOT_SEEDED: "Role belum tersedia di database.",
  INVALID_BUILDING_SCOPE: "Gedung yang dipilih tidak valid.",
  INVALID_FAMILY_SCOPE: "Family equipment tidak valid.",
  BUILDING_SCOPE_REQUIRED: "Role ini wajib memiliki minimal satu gedung.",
  SELF_ROLE_CHANGE_FORBIDDEN: "Anda tidak dapat mengubah role sendiri.",
  SELF_SCOPE_CHANGE_FORBIDDEN: "Anda tidak dapat mengubah scope sendiri.",
  SELF_DISABLE_FORBIDDEN: "Anda tidak dapat menonaktifkan akun sendiri.",
  SELF_LOCK_FORBIDDEN: "Anda tidak dapat mengunci akun sendiri.",
  SELF_PASSWORD_RESET_FORBIDDEN: "Gunakan menu profil untuk mengganti password sendiri.",
  SELF_SESSION_REVOKE_FORBIDDEN: "Gunakan menu profil untuk mengelola sesi sendiri.",
  SELF_EMAIL_CHANGE_FORBIDDEN: "Email akun sendiri tidak dapat diubah dari halaman ini.",
  LAST_ADMIN_FORBIDDEN: "Admin aktif terakhir tidak dapat diturunkan atau dinonaktifkan.",
  CONFLICT: "Terjadi konflik data. Muat ulang halaman lalu coba lagi.",
  WEAK_PASSWORD: "Password tidak memenuhi kebijakan keamanan.",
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

function parseFamilies(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    ),
  ];
}

export function TemporaryPasswordDialog({
  title,
  username,
  password,
  onClose,
}: {
  title: string;
  username: string;
  password: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const titleId = useId();

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{title}</h2>
        <p>
          Password sementara untuk <strong>{username}</strong> hanya ditampilkan
          sekali. Salin dan serahkan ke pengguna; pengguna wajib menggantinya saat
          login berikutnya.
        </p>
        <div className="secret-box" aria-label="Password sementara">
          {password}
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={copy} autoFocus>
            {copied ? "Tersalin" : "Salin password"}
          </button>
          <button type="button" className="primary-button" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

export function CreateUserForm({
  buildings,
  roles,
  familyOptions,
}: {
  buildings: BuildingOption[];
  roles: RoleOption[];
  familyOptions: string[];
}) {
  const router = useRouter();
  const familyListId = useId();
  const [employeeCode, setEmployeeCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [roleCode, setRoleCode] = useState<RoleCode>("TECHNICIAN");
  const [selectedBuildings, setSelectedBuildings] = useState<number[]>([]);
  const [families, setFamilies] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    id: number;
    username: string;
    temporaryPassword: string | null;
  } | null>(null);

  const isGlobal = roleCode === "ADMIN" || roleCode === "CHIEF";

  function toggleBuilding(id: number) {
    setSelectedBuildings((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await api("/api/users", "POST", {
      employeeCode: employeeCode.trim(),
      name: name.trim(),
      email: email.trim(),
      username: username.trim(),
      roleCode,
      buildingIds: isGlobal ? [] : selectedBuildings,
      familyRestrictions: parseFamilies(families),
    });
    setPending(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    const user =
      result.data.user && typeof result.data.user === "object"
        ? (result.data.user as { id?: unknown })
        : null;
    const temporaryPassword =
      typeof result.data.temporaryPassword === "string"
        ? result.data.temporaryPassword
        : null;
    setCreated({
      id: typeof user?.id === "number" ? user.id : 0,
      username: username.trim().toLowerCase(),
      temporaryPassword,
    });
  }

  if (created) {
    return (
      <div className="asset-panel user-form">
        <div className="alert alert-success" role="status">
          User berhasil dibuat.
        </div>
        <div className="form-actions">
          <Link
            href={created.id > 0 ? `/users/${created.id}` : "/users"}
            className="primary-button"
          >
            Lihat detail user
          </Link>
          <button
            type="button"
            className="secondary-button"
            onClick={() => router.push("/users")}
          >
            Kembali ke daftar
          </button>
        </div>
        {created.temporaryPassword && (
          <TemporaryPasswordDialog
            title="Password sementara dibuat"
            username={created.username}
            password={created.temporaryPassword}
            onClose={() => setCreated(null)}
          />
        )}
      </div>
    );
  }

  return (
    <form className="asset-panel user-form" onSubmit={submit} aria-label="Form tambah user">
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="new-employee-code">NIP / Kode karyawan</label>
          <input
            id="new-employee-code"
            value={employeeCode}
            onChange={(event) => setEmployeeCode(event.target.value)}
            required
            maxLength={64}
            autoComplete="off"
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-name">Nama lengkap</label>
          <input
            id="new-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-email">Email</label>
          <input
            id="new-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            maxLength={254}
            autoComplete="off"
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-username">Username</label>
          <input
            id="new-username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
            minLength={3}
            maxLength={64}
            pattern="[a-zA-Z0-9._-]+"
            autoComplete="off"
          />
          <small>3–64 karakter: huruf, angka, titik, minus, underscore.</small>
        </div>
        <div className="form-field">
          <label htmlFor="new-role">Role</label>
          <select
            id="new-role"
            value={roleCode}
            onChange={(event) => setRoleCode(event.target.value as RoleCode)}
          >
            {roles.map((role) => (
              <option key={role.code} value={role.code}>
                {role.name} ({role.code})
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="new-families">Family equipment (opsional)</label>
          <input
            id="new-families"
            list={familyListId}
            value={families}
            onChange={(event) => setFamilies(event.target.value)}
            placeholder="Pisahkan dengan koma, mis. HVAC, Electrical"
          />
          <datalist id={familyListId}>
            {familyOptions.map((family) => (
              <option key={family} value={family} />
            ))}
          </datalist>
          <small>Kosongkan bila tidak ada pembatasan family.</small>
        </div>
        <fieldset className="form-field form-field-full form-fieldset">
          <legend>Gedung (wajib untuk role non-global)</legend>
          {isGlobal ? (
            <small>Role {roleCode} memiliki akses global ke semua gedung.</small>
          ) : buildings.length === 0 ? (
            <small>Belum ada gedung aktif.</small>
          ) : (
            <div className="checkbox-grid">
              {buildings.map((building) => (
                <label key={building.id} className="checkbox-item">
                  <input
                    type="checkbox"
                    checked={selectedBuildings.includes(building.id)}
                    onChange={() => toggleBuilding(building.id)}
                  />
                  {building.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      </div>
      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Menyimpan..." : "Buat user"}
        </button>
        <Link href="/users" className="secondary-button">
          Batal
        </Link>
      </div>
      <p className="sr-only" aria-live="polite">
        {pending ? "Sedang menyimpan data user" : ""}
      </p>
    </form>
  );
}

export function ProfileForm({
  userId,
  initialName,
  initialEmail,
  allowEmail,
}: {
  userId: number;
  initialName: string;
  initialEmail: string;
  allowEmail: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    setError(null);
    const result = await api(`/api/users/${userId}`, "PATCH", {
      name: name.trim(),
      ...(allowEmail ? { email: email.trim() } : {}),
    });
    setPending(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    setMessage("Profil berhasil diperbarui.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} aria-label="Form edit profil">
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
        <div className="form-field">
          <label htmlFor={`profile-name-${userId}`}>Nama</label>
          <input
            id={`profile-name-${userId}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
          />
        </div>
        <div className="form-field">
          <label htmlFor={`profile-email-${userId}`}>Email</label>
          <input
            id={`profile-email-${userId}`}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={!allowEmail}
            required={allowEmail}
            maxLength={254}
          />
          {!allowEmail && <small>Email akun sendiri tidak dapat diubah di sini.</small>}
        </div>
      </div>
      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Menyimpan..." : "Simpan profil"}
        </button>
      </div>
    </form>
  );
}

export function AccessForm({
  userId,
  roles,
  buildings,
  familyOptions,
  initialRoleCode,
  initialBuildingIds,
  initialFamilies,
}: {
  userId: number;
  roles: RoleOption[];
  buildings: BuildingOption[];
  familyOptions: string[];
  initialRoleCode: RoleCode;
  initialBuildingIds: number[];
  initialFamilies: string[];
}) {
  const router = useRouter();
  const familyListId = useId();
  const [roleCode, setRoleCode] = useState<RoleCode>(initialRoleCode);
  const [selectedBuildings, setSelectedBuildings] = useState<number[]>(initialBuildingIds);
  const [families, setFamilies] = useState(initialFamilies.join(", "));
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isGlobal = roleCode === "ADMIN" || roleCode === "CHIEF";
  const roleChanged = roleCode !== initialRoleCode;

  function toggleBuilding(id: number) {
    setSelectedBuildings((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      roleChanged &&
      !window.confirm(
        `Ubah role menjadi ${roleCode}? Perubahan role dan scope berlaku langsung pada sesi aktif user.`,
      )
    ) {
      return;
    }
    setPending(true);
    setMessage(null);
    setError(null);
    const result = await api(`/api/users/${userId}/access`, "PUT", {
      roleCode,
      buildingIds: isGlobal ? [] : selectedBuildings,
      familyRestrictions: parseFamilies(families),
      reason: reason.trim(),
    });
    setPending(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    setMessage("Role dan scope berhasil diperbarui.");
    router.refresh();
  }

  return (
    <form onSubmit={submit} aria-label="Form role dan scope">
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
        <div className="form-field">
          <label htmlFor={`access-role-${userId}`}>Role</label>
          <select
            id={`access-role-${userId}`}
            value={roleCode}
            onChange={(event) => setRoleCode(event.target.value as RoleCode)}
          >
            {roles.map((role) => (
              <option key={role.code} value={role.code}>
                {role.name} ({role.code})
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor={`access-families-${userId}`}>Family equipment (opsional)</label>
          <input
            id={`access-families-${userId}`}
            list={familyListId}
            value={families}
            onChange={(event) => setFamilies(event.target.value)}
            placeholder="Pisahkan dengan koma"
          />
          <datalist id={familyListId}>
            {familyOptions.map((family) => (
              <option key={family} value={family} />
            ))}
          </datalist>
        </div>
        <fieldset className="form-field form-field-full form-fieldset">
          <legend>Gedung</legend>
          {isGlobal ? (
            <small>Role {roleCode} memiliki akses global; penugasan gedung akan dihapus.</small>
          ) : buildings.length === 0 ? (
            <small>Belum ada gedung aktif.</small>
          ) : (
            <div className="checkbox-grid">
              {buildings.map((building) => (
                <label key={building.id} className="checkbox-item">
                  <input
                    type="checkbox"
                    checked={selectedBuildings.includes(building.id)}
                    onChange={() => toggleBuilding(building.id)}
                  />
                  {building.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div className="form-field form-field-full">
          <label htmlFor={`access-reason-${userId}`}>Alasan perubahan (opsional)</label>
          <input
            id={`access-reason-${userId}`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
          />
        </div>
      </div>
      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Menyimpan..." : "Simpan role & scope"}
        </button>
      </div>
    </form>
  );
}

export function StatusActions({
  userId,
  status,
}: {
  userId: number;
  status: "ACTIVE" | "INACTIVE" | "LOCKED";
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function mutate(
    key: string,
    payload: Record<string, unknown>,
    confirmation: string,
  ) {
    if (!window.confirm(confirmation)) return;
    setPending(key);
    setMessage(null);
    setError(null);
    const result = await api(`/api/users/${userId}/status`, "POST", {
      ...payload,
      reason: reason.trim(),
    });
    setPending(null);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    setMessage("Status akun berhasil diperbarui.");
    setReason("");
    router.refresh();
  }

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
      <div className="form-field">
        <label htmlFor={`status-reason-${userId}`}>Alasan tindakan (opsional)</label>
        <input
          id={`status-reason-${userId}`}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={300}
        />
      </div>
      <div className="form-actions">
        {status === "ACTIVE" && (
          <>
            <button
              type="button"
              className="danger-button"
              disabled={pending !== null}
              onClick={() =>
                mutate(
                  "deactivate",
                  { isActive: false },
                  "Nonaktifkan akun ini? Semua sesi aktif user akan dicabut.",
                )
              }
            >
              {pending === "deactivate" ? "Memproses..." : "Nonaktifkan akun"}
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={pending !== null}
              onClick={() =>
                mutate(
                  "lock",
                  { isLocked: true },
                  "Kunci akun ini? User tidak dapat login sampai kunci dibuka.",
                )
              }
            >
              {pending === "lock" ? "Memproses..." : "Kunci akun"}
            </button>
          </>
        )}
        {status === "INACTIVE" && (
          <button
            type="button"
            className="primary-button"
            disabled={pending !== null}
            onClick={() =>
              mutate(
                "activate",
                { isActive: true },
                "Aktifkan kembali akun ini?",
              )
            }
          >
            {pending === "activate" ? "Memproses..." : "Aktifkan akun"}
          </button>
        )}
        {status === "LOCKED" && (
          <button
            type="button"
            className="primary-button"
            disabled={pending !== null}
            onClick={() =>
              mutate(
                "unlock",
                { isLocked: false },
                "Buka kunci akun ini? User dapat login kembali.",
              )
            }
          >
            {pending === "unlock" ? "Memproses..." : "Buka kunci akun"}
          </button>
        )}
      </div>
    </div>
  );
}

export function SecurityActions({
  userId,
  username,
}: {
  userId: number;
  username: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"reset" | "revoke" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);

  async function resetPassword() {
    if (
      !window.confirm(
        "Buat password sementara baru? Semua sesi aktif user akan dicabut dan password lama tidak berlaku lagi.",
      )
    ) {
      return;
    }
    setPending("reset");
    setMessage(null);
    setError(null);
    const result = await api(`/api/users/${userId}/reset-password`, "POST", {});
    setPending(null);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    const temp =
      typeof result.data.temporaryPassword === "string"
        ? result.data.temporaryPassword
        : null;
    if (temp) setTemporaryPassword(temp);
    setMessage("Password sementara berhasil dibuat.");
    router.refresh();
  }

  async function revokeSessions() {
    if (!window.confirm("Cabut semua sesi aktif user ini? User harus login ulang.")) {
      return;
    }
    setPending("revoke");
    setMessage(null);
    setError(null);
    const result = await api(`/api/users/${userId}/sessions/revoke`, "POST", {});
    setPending(null);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    const count =
      typeof result.data.revokedSessions === "number"
        ? result.data.revokedSessions
        : 0;
    setMessage(`${count} sesi aktif berhasil dicabut.`);
    router.refresh();
  }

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
      <div className="form-actions">
        <button
          type="button"
          className="danger-button"
          disabled={pending !== null}
          onClick={resetPassword}
        >
          {pending === "reset" ? "Memproses..." : "Reset password admin"}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={pending !== null}
          onClick={revokeSessions}
        >
          {pending === "revoke" ? "Memproses..." : "Cabut semua sesi"}
        </button>
      </div>
      {temporaryPassword && (
        <TemporaryPasswordDialog
          title="Password sementara baru"
          username={username}
          password={temporaryPassword}
          onClose={() => setTemporaryPassword(null)}
        />
      )}
    </div>
  );
}

function formatDateTime(value: string | Date): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date)
    : "—";
}

function JsonCell({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span>—</span>;
  return <code className="audit-json">{JSON.stringify(value, null, 2)}</code>;
}

export function AuditLogTable({
  logs,
  showActor = true,
}: {
  logs: AuditLogItem[];
  showActor?: boolean;
}) {
  if (logs.length === 0) {
    return (
      <div className="empty-state">
        <strong>Belum ada catatan audit</strong>
        <p>Perubahan pada akun ini akan tercatat otomatis di sini.</p>
      </div>
    );
  }
  return (
    <div
      className="asset-table-wrapper"
      tabIndex={0}
      role="region"
      aria-label="Tabel audit log"
    >
      <table className="asset-table audit-table">
        <caption className="sr-only">Audit log</caption>
        <thead>
          <tr>
            <th scope="col">Waktu</th>
            {showActor && <th scope="col">Aktor</th>}
            <th scope="col">Aksi</th>
            <th scope="col">Entitas</th>
            <th scope="col">Hasil</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
            <th scope="col">Alasan / Request</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => (
            <tr key={log.id}>
              <td>{formatDateTime(log.createdAt)}</td>
              {showActor && (
                <td>
                  {log.actor ? (
                    <>
                      <strong>{log.actor.name}</strong>
                      <small>{log.actor.email}</small>
                    </>
                  ) : (
                    <span>—</span>
                  )}
                </td>
              )}
              <td>
                <strong>{log.action}</strong>
                <small>{log.module}</small>
              </td>
              <td>
                {log.entityType ?? "—"}
                {log.entityId ? <small>#{log.entityId}</small> : null}
              </td>
              <td>
                <span
                  className={`status-badge ${
                    log.result === "DENIED" || log.result === "CSRF_REJECTED"
                      ? "status-warning"
                      : "status-active"
                  }`}
                >
                  {log.result ?? "SUCCESS"}
                </span>
              </td>
              <td>
                <JsonCell value={log.oldValues} />
              </td>
              <td>
                <JsonCell value={log.newValues} />
              </td>
              <td>
                {log.reason ? <div>{log.reason}</div> : null}
                {log.requestId ? <small>Req: {log.requestId}</small> : null}
                {log.ipAddress ? <small>IP: {log.ipAddress}</small> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
