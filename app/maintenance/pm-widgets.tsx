"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type ApiFailure = {
  ok: false;
  code: string;
  message: string;
  details?: Record<string, unknown>;
};

type ApiResult = { ok: true; data: unknown } | ApiFailure;

const ERROR_LABELS: Record<string, string> = {
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  NOT_FOUND: "Data tidak ditemukan atau berada di luar scope akses Anda.",
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  DUPLICATE_CODE: "Kode template sudah digunakan.",
  ASSET_NOT_SCHEDULABLE: "Aset OUT_OF_SERVICE/RETIRED tidak dapat dijadwalkan.",
  INVALID_ASSIGNEE: "Petugas tidak valid untuk gedung aset.",
  TEMPLATE_NOT_PUBLISHED: "Template harus berstatus PUBLISHED dan aktif.",
  TEMPLATE_EQUIPMENT_MISMATCH: "Template tidak sesuai dengan equipment type aset.",
  TEMPLATE_LOCKED: "Template published/archived bersifat immutable. Buat versi baru.",
  INVALID_STATE: "Status jadwal tidak mengizinkan tindakan ini.",
  STALE: "Data telah diperbarui pengguna lain. Muat ulang data.",
  APPROVAL_NOT_PENDING: "Tidak ada perubahan yang menunggu persetujuan.",
  SELF_APPROVAL: "Pemohon tidak dapat menyetujui perubahannya sendiri.",
  WRONG_APPROVER_ROLE: "Role Anda tidak berwenang untuk tahap persetujuan ini.",
  DUPLICATE_PM_WINDOW: "WO untuk jadwal dan tanggal ini sudah ada.",
  CONFIG_ERROR: "Konfigurasi persetujuan Work Order belum valid.",
  NETWORK_ERROR: "Gagal menghubungi server.",
};

type ApiErrorBody = {
  error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
  message?: string;
};

export async function apiRequest(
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
    if (!response.ok) {
      const value =
        json && typeof json === "object" && !Array.isArray(json)
          ? (json as ApiErrorBody)
          : {};
      if (value.error && typeof value.error === "object") {
        const code = value.error.code ?? "ERROR";
        return {
          ok: false,
          code,
          message: value.error.message ?? ERROR_LABELS[code] ?? "Terjadi kesalahan.",
          details: value.error.details,
        };
      }
      if (typeof value.error === "string") {
        return {
          ok: false,
          code: value.error,
          message: value.message ?? ERROR_LABELS[value.error] ?? "Terjadi kesalahan.",
        };
      }
      return { ok: false, code: "ERROR", message: "Terjadi kesalahan." };
    }
    const data =
      json && typeof json === "object" && !Array.isArray(json)
        ? (json as { data?: unknown }).data
        : undefined;
    return { ok: true, data };
  } catch {
    return { ok: false, code: "NETWORK_ERROR", message: ERROR_LABELS.NETWORK_ERROR };
  }
}

export function GenerateDueButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await apiRequest("/api/pm/generate-due", "POST", {});
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const data = result.data as { generated?: number; skipped?: number; failed?: number };
    setMessage(
      `Generate selesai: ${data.generated ?? 0} WO dibuat, ${data.skipped ?? 0} dilewati, ${data.failed ?? 0} gagal.`,
    );
    router.refresh();
  }

  return (
    <div className="pm-inline-action">
      <button type="button" className="secondary-button" onClick={run} disabled={busy}>
        {busy ? "Memproses..." : "Generate WO Jatuh Tempo"}
      </button>
      {message && <span className="form-hint" role="status">{message}</span>}
      {error && <span className="form-error" role="alert">{error}</span>}
    </div>
  );
}

export function TemplateLifecycleActions({
  template,
}: {
  template: { id: number; status: string; updatedAt: string; version: number; code: string };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: "publish" | "version") {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result =
      action === "publish"
        ? await apiRequest(`/api/pm/templates/${template.id}/publish`, "POST", {
            updatedAt: template.updatedAt,
          })
        : await apiRequest(`/api/pm/templates/${template.id}/versions`, "POST", {});
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const data = result.data as { id?: number } | undefined;
    if (action === "version" && data?.id) {
      router.push(`/maintenance/templates/${data.id}`);
    }
    router.refresh();
  }

  return (
    <div className="pm-inline-action">
      {template.status === "DRAFT" && (
        <button
          type="button"
          className="primary-button"
          onClick={() => run("publish")}
          disabled={busy}
        >
          {busy ? "Memproses..." : "Publish Template"}
        </button>
      )}
      {template.status !== "DRAFT" && (
        <button
          type="button"
          className="secondary-button"
          onClick={() => run("version")}
          disabled={busy}
        >
          {busy ? "Memproses..." : "Buat Versi Baru"}
        </button>
      )}
      {error && <span className="form-error" role="alert">{error}</span>}
    </div>
  );
}
