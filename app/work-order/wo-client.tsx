"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { WoDetailDto } from "@/lib/work-orders/service";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  WO_PRIORITIES,
  WO_TYPES,
  type WoStatus,
} from "@/lib/work-orders/rules";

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
  ASSET_NOT_SELECTABLE: "Aset tidak dapat dipilih atau tidak sesuai scope.",
  ASSET_REQUIRED: "Aset wajib dipilih.",
  ASSET_BUILDING_MISMATCH: "Aset harus berada di gedung Work Request.",
  INVALID_ASSIGNEE: "Petugas tidak valid untuk gedung Work Order ini.",
  REQUIREMENTS_INCOMPLETE: "Syarat transisi belum terpenuhi.",
  INVALID_TRANSITION: "Transisi status tidak diizinkan.",
  LOCKED: "Work Order terkunci pada status ini.",
  STALE: "Work Order telah diperbarui. Tinjau perubahan sebelum melanjutkan.",
  APPROVAL_REQUIRED: "Persetujuan belum lengkap.",
  APPROVAL_NOT_PENDING: "Persetujuan sudah diputuskan.",
  SELF_APPROVAL: "Pembuat Work Order tidak dapat menyetujui Work Order sendiri.",
  WRONG_APPROVER_ROLE: "Role Anda tidak berwenang untuk tahap persetujuan ini.",
  WR_ALREADY_CONVERTED: "Work Request sudah dikonversi menjadi Work Order.",
  ATTACHMENT_LIMIT: "Batas jumlah lampiran Work Order tercapai.",
  FILE_TOO_LARGE: "Ukuran file maksimum 5 MB.",
  UNSUPPORTED_FILE_TYPE: "File harus berupa JPEG, PNG, atau WEBP.",
  CONFIG_ERROR: "Konfigurasi persetujuan Work Order belum valid. Hubungi administrator.",
  NETWORK_ERROR: "Gagal menghubungi server.",
};

type ApiErrorBody = {
  error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
  message?: string;
};

async function apiRequest(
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

function failureMessage(result: ApiFailure): string {
  const missing = result.details?.missing;
  if (Array.isArray(missing) && missing.length > 0) {
    return `${result.message} Kekurangan: ${missing.map(String).join(", ")}`;
  }
  return result.message;
}

// ---------------------------------------------------------------------------
// Create form
// ---------------------------------------------------------------------------

type AssetOption = {
  id: number;
  assetCode: string;
  assetName: string;
  status: string;
  building?: { name?: string } | null;
  floor?: { name?: string } | null;
  room?: { name?: string } | null;
};

export function WoCreateForm({ buildings }: { buildings: { id: number; name: string }[] }) {
  const router = useRouter();
  const [assets, setAssets] = useState<AssetOption[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [buildingFilter, setBuildingFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState("CM");

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ pageSize: "100", sort: "assetCode", order: "asc" });
    if (buildingFilter) params.set("buildingId", buildingFilter);
    fetch(`/api/assets?${params.toString()}`, { cache: "no-store" })
      .then(async (response) => {
        const json: unknown = await response.json().catch(() => null);
        if (!alive) return;
        if (!response.ok || !json || typeof json !== "object") {
          setAssets([]);
          return;
        }
        const data = (json as { data?: unknown }).data;
        if (Array.isArray(data)) setAssets(data as AssetOption[]);
      })
      .catch(() => {
        if (alive) setAssets([]);
      })
      .finally(() => {
        if (alive) setLoadingAssets(false);
      });
    return () => {
      alive = false;
    };
  }, [buildingFilter]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fd = new FormData(event.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const assetId = Number.parseInt(text("assetId"), 10);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      setError("Pilih aset terlebih dahulu.");
      return;
    }
    const dueAt = text("dueAt");
    const estimatedCost = text("estimatedCost");
    const payload: Record<string, unknown> = {
      type,
      assetId,
      title: text("title"),
      description: text("description") || null,
      priority: text("priority") || "MEDIUM",
      dueAt: dueAt ? new Date(dueAt).toISOString() : null,
      estimatedCost: estimatedCost || null,
      requiresShutdown: fd.get("requiresShutdown") === "on",
      isEmergency: fd.get("isEmergency") === "on",
    };
    setBusy(true);
    setError(null);
    const result = await apiRequest("/api/work-orders", "POST", payload);
    setBusy(false);
    if (!result.ok) {
      setError(failureMessage(result));
      return;
    }
    const created = result.data as { id?: number } | undefined;
    if (created?.id) router.push(`/work-order/${created.id}`);
    else router.push("/work-order");
  }

  return (
    <form className="asset-panel asset-form wr-mobile-form" onSubmit={submit}>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <fieldset className="form-section">
        <legend>Identitas Work Order</legend>
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="wo-title">Judul *</label>
            <input id="wo-title" name="title" required minLength={3} maxLength={120} />
          </div>
          <div className="form-field">
            <label htmlFor="wo-type">Tipe *</label>
            <select id="wo-type" value={type} onChange={(e) => setType(e.target.value)}>
              {WO_TYPES.map((item) => (
                <option key={item} value={item}>
                  {TYPE_LABELS[item]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="wo-priority">Prioritas</label>
            <select id="wo-priority" name="priority" defaultValue="MEDIUM">
              {WO_PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {PRIORITY_LABELS[item]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="wo-description">Deskripsi masalah / instruksi</label>
            <textarea id="wo-description" name="description" rows={4} maxLength={2000} />
          </div>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>Aset &amp; Lokasi</legend>
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="wo-building-filter">Filter gedung aset</label>
            <select
              id="wo-building-filter"
              value={buildingFilter}
              onChange={(e) => {
                setLoadingAssets(true);
                setBuildingFilter(e.target.value);
              }}
            >
              <option value="">Semua gedung</option>
              {buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="wo-asset">Aset *</label>
            <select id="wo-asset" name="assetId" required defaultValue="">
              <option value="" disabled>
                {loadingAssets ? "Memuat aset..." : "Pilih aset dalam scope Anda"}
              </option>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetCode} — {asset.assetName} ({asset.status})
                  {asset.building?.name ? ` · ${asset.building.name}` : ""}
                </option>
              ))}
            </select>
            <small className="form-hint">
              Tipe PM hanya untuk aset ACTIVE. Aset RETIRED ditolak server.
            </small>
          </div>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>Rencana &amp; Approval</legend>
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="wo-due">Tenggat</label>
            <input id="wo-due" name="dueAt" type="datetime-local" />
          </div>
          <div className="form-field">
            <label htmlFor="wo-cost">Estimasi biaya (Rp)</label>
            <input
              id="wo-cost"
              name="estimatedCost"
              inputMode="decimal"
              placeholder="1250000.00"
              pattern="^\d{1,12}(\.\d{1,2})?$"
            />
            <small className="form-hint">String desimal non-negatif, maks. 2 angka desimal.</small>
          </div>
          <div className="form-field wr-check-field">
            <label htmlFor="wo-shutdown">
              <input id="wo-shutdown" name="requiresShutdown" type="checkbox" /> Perlu shutdown
            </label>
          </div>
          <div className="form-field wr-check-field">
            <label htmlFor="wo-emergency">
              <input id="wo-emergency" name="isEmergency" type="checkbox" /> Darurat (mulai tanpa
              menunggu approval)
            </label>
          </div>
        </div>
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "Menyimpan..." : "Buat Work Order"}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Detail actions
// ---------------------------------------------------------------------------

const FLOW_ACTIONS: Record<
  WoStatus,
  { to: WoStatus; label: string; tone: "primary" | "secondary" | "danger"; needsReason?: boolean; needsNote?: boolean }[]
> = {
  OPEN: [{ to: "CANCELLED", label: "Batalkan WO", tone: "danger", needsReason: true }],
  ASSIGNED: [
    { to: "IN_PROGRESS", label: "Mulai Pengerjaan", tone: "primary" },
    { to: "CANCELLED", label: "Batalkan WO", tone: "danger", needsReason: true },
  ],
  IN_PROGRESS: [
    { to: "WAITING_PART", label: "Tahan (Tunggu Part)", tone: "secondary", needsReason: true },
    { to: "DONE", label: "Ajukan Selesai", tone: "primary", needsNote: true },
    { to: "CANCELLED", label: "Batalkan WO", tone: "danger", needsReason: true },
  ],
  WAITING_PART: [
    { to: "IN_PROGRESS", label: "Lanjutkan Pengerjaan", tone: "primary" },
    { to: "CANCELLED", label: "Batalkan WO", tone: "danger", needsReason: true },
  ],
  DONE: [
    { to: "VERIFIED", label: "Verifikasi", tone: "primary" },
    { to: "IN_PROGRESS", label: "Kembalikan ke Pengerjaan", tone: "secondary", needsReason: true },
  ],
  VERIFIED: [{ to: "CLOSED", label: "Tutup Work Order", tone: "primary" }],
  CLOSED: [],
  CANCELLED: [],
};

export type WoDetailPermissions = {
  canUpdate: boolean;
  canExecute: boolean;
  canAssign: boolean;
  canVerify: boolean;
  canClose: boolean;
  canCloseAny: boolean;
  canCancel: boolean;
  canCancelAny: boolean;
  canApprove: boolean;
  canCorrect: boolean;
  canReadCost: boolean;
  userId: number;
  role: string;
};

export function WoDetailActions({
  wo,
  permissions,
}: {
  wo: WoDetailDto;
  permissions: WoDetailPermissions;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [completionNote, setCompletionNote] = useState("");
  const [activeAction, setActiveAction] = useState<WoStatus | null>(null);
  const [assignees, setAssignees] = useState<{ id: number; name: string }[]>([]);
  const [assigneeId, setAssigneeId] = useState("");
  const [showAssign, setShowAssign] = useState(false);
  const [taskDesc, setTaskDesc] = useState("");
  const [showTask, setShowTask] = useState(false);
  const [showCorrect, setShowCorrect] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctTitle, setCorrectTitle] = useState(wo.title);
  const [correctDescription, setCorrectDescription] = useState(wo.description ?? "");
  const [correctEstimated, setCorrectEstimated] = useState(
    "estimatedCost" in wo ? wo.estimatedCost ?? "" : "",
  );
  const [correctActual, setCorrectActual] = useState(
    "actualCost" in wo ? wo.actualCost ?? "" : "",
  );
  const base = `/api/work-orders/${wo.id}`;

  const isAssignee = wo.assigneeId === permissions.userId;
  const locked = wo.status === "CLOSED" || wo.status === "CANCELLED";
  const canExecuteStatus = permissions.canExecute && isAssignee;
  const execStatus =
    wo.status === "IN_PROGRESS" || wo.status === "WAITING_PART" || wo.status === "ASSIGNED"
      ? wo.status
      : null;

  async function reload(result: ApiResult, successMessage: string) {
    if (!result.ok) {
      setError(failureMessage(result));
      return false;
    }
    setError(null);
    setNotice(successMessage);
    router.refresh();
    return true;
  }

  async function runTransition(to: WoStatus) {
    if (busy) return;
    setBusy(true);
    const result = await apiRequest(`${base}/transition`, "POST", {
      to,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(completionNote.trim() ? { completionNote: completionNote.trim() } : {}),
    });
    setBusy(false);
    if (await reload(result, `Status Work Order diperbarui menjadi ${STATUS_LABELS[to]}.`)) {
      setActiveAction(null);
      setReason("");
      setCompletionNote("");
    }
  }

  async function openAssign() {
    setShowAssign(true);
    setError(null);
    const response = await fetch(`${base}/assignee-options`, { cache: "no-store" });
    const json: unknown = await response.json().catch(() => null);
    if (response.ok && json && typeof json === "object") {
      const data = (json as { data?: unknown }).data;
      if (Array.isArray(data)) {
        const options = data as { id: number; name: string }[];
        setAssignees(options);
        setAssigneeId(
          options.some((opt) => opt.id === wo.assigneeId)
            ? String(wo.assigneeId)
            : options[0]
              ? String(options[0].id)
              : "",
        );
      }
    }
  }

  async function submitAssign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const id = Number.parseInt(assigneeId, 10);
    if (!Number.isInteger(id) || id <= 0) {
      setError("Pilih petugas yang valid.");
      return;
    }
    setBusy(true);
    const result = await apiRequest(`${base}/assign`, "POST", { assigneeId: id });
    setBusy(false);
    if (await reload(result, "Work Order berhasil ditugaskan.")) setShowAssign(false);
  }

  async function submitTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || taskDesc.trim().length === 0) return;
    setBusy(true);
    const result = await apiRequest(`${base}/tasks`, "POST", {
      description: taskDesc.trim(),
      isRequired: true,
    });
    setBusy(false);
    if (await reload(result, "Tugas ditambahkan.")) {
      setTaskDesc("");
      setShowTask(false);
    }
  }

  async function toggleTask(taskId: number, isDone: boolean) {
    if (busy) return;
    setBusy(true);
    const result = await apiRequest(`${base}/tasks/${taskId}`, "PATCH", { isDone });
    setBusy(false);
    await reload(result, "Checklist diperbarui.");
  }

  async function deleteTask(taskId: number) {
    if (busy) return;
    setBusy(true);
    const result = await apiRequest(`${base}/tasks/${taskId}`, "DELETE");
    setBusy(false);
    await reload(result, "Tugas dihapus.");
  }

  async function decideApproval(role: string, decision: "APPROVED" | "REJECTED") {
    if (busy) return;
    setBusy(true);
    const result = await apiRequest(`${base}/approvals/${role}`, "PATCH", {
      decision,
      ...(reason.trim() ? { note: reason.trim() } : {}),
    });
    setBusy(false);
    if (await reload(result, `Persetujuan ${role} dicatat sebagai ${decision}.`)) {
      setReason("");
    }
  }

  async function uploadAttachment(file: File, kind: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", file);
    try {
      const response = await fetch(`${base}/attachments`, { method: "POST", body: fd });
      const json: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const value =
          json && typeof json === "object" && "error" in json
            ? (json as { error?: { code?: string; message?: string; details?: Record<string, unknown> } }).error
            : undefined;
        setError(
          value?.message ?? (value?.code ? ERROR_LABELS[value.code] : null) ?? "Gagal mengunggah.",
        );
      } else {
        setNotice("Lampiran berhasil diunggah.");
        router.refresh();
      }
    } catch {
      setError(ERROR_LABELS.NETWORK_ERROR);
    }
    setBusy(false);
  }

  async function removeAttachment(attId: number) {
    if (busy) return;
    setBusy(true);
    const result = await apiRequest(`${base}/attachments/${attId}`, "DELETE");
    setBusy(false);
    await reload(result, "Lampiran dihapus.");
  }

  async function submitCorrection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const payload: Record<string, unknown> = {
      correctionReason: correctionReason.trim(),
      title: correctTitle.trim(),
      description: correctDescription.trim() || null,
    };
    if (correctEstimated.trim() !== "") payload.estimatedCost = correctEstimated.trim();
    if (correctActual.trim() !== "") payload.actualCost = correctActual.trim();
    const result = await apiRequest(base, "PATCH", payload);
    setBusy(false);
    if (await reload(result, "Koreksi Work Order disimpan.")) {
      setShowCorrect(false);
      setCorrectionReason("");
    }
  }

  const possibleActions = FLOW_ACTIONS[wo.status].filter((action) => {
    if (action.to === "CANCELLED") {
      return action.to === "CANCELLED" &&
        (wo.status === "IN_PROGRESS" || wo.status === "WAITING_PART"
          ? permissions.canCancelAny
          : permissions.canCancel);
    }
    if (action.to === "IN_PROGRESS" && wo.status === "ASSIGNED") {
      return canExecuteStatus;
    }
    if (action.to === "WAITING_PART" || (action.to === "IN_PROGRESS" && wo.status === "WAITING_PART")) {
      return canExecuteStatus || permissions.canUpdate;
    }
    if (action.to === "DONE") return canExecuteStatus;
    if (action.to === "VERIFIED" || (action.to === "IN_PROGRESS" && wo.status === "DONE")) {
      return permissions.canVerify;
    }
    if (action.to === "CLOSED") {
      const needsApproval =
        "approvals" in wo && wo.approvals.some((approval) => approval.status === "PENDING");
      return needsApproval ? permissions.canCloseAny : permissions.canClose;
    }
    return false;
  });

  const myApprovals =
    "approvals" in wo
      ? wo.approvals.filter(
          (approval) =>
            approval.status === "PENDING" &&
            approval.requiredRole === permissions.role &&
            wo.createdById !== permissions.userId,
        )
      : [];

  return (
    <div className="wo-detail-actions">
      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="wo-action-bar">
        {!locked && permissions.canAssign && (
          <button type="button" className="secondary-button" onClick={() => void openAssign()}>
            {wo.assigneeId ? "Ganti Petugas" : "Assign Petugas"}
          </button>
        )}
        {!locked && permissions.canUpdate && ["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_PART"].includes(wo.status) && (
          <button type="button" className="secondary-button" onClick={() => setShowTask((v) => !v)}>
            Tambah Tugas
          </button>
        )}
        {permissions.canCorrect && wo.status !== "CANCELLED" && (
          <button type="button" className="secondary-button" onClick={() => setShowCorrect((v) => !v)}>
            {wo.status === "CLOSED" ? "Koreksi WO" : "Koreksi Data"}
          </button>
        )}
        {possibleActions.map((action) => {
          const onClick = () => {
            if (action.needsReason || action.needsNote) {
              setActiveAction(action.to);
              setReason("");
              setCompletionNote("");
            } else {
              void runTransition(action.to);
            }
          };
          return (
            <button
              key={action.to}
              type="button"
              className={
                action.tone === "primary"
                  ? "primary-button"
                  : action.tone === "danger"
                    ? "danger-button"
                    : "secondary-button"
              }
              disabled={busy}
              onClick={onClick}
            >
              {action.label}
            </button>
          );
        })}
      </div>

      {activeAction && (
        <div className="asset-panel wo-inline-panel">
          <h2>Konfirmasi: {STATUS_LABELS[activeAction]}</h2>
          <p className="form-hint">Sertakan alasan/catatan yang dipersyaratkan.</p>
          <div className="form-field">
            <label htmlFor="wo-transition-reason">Alasan</label>
            <textarea
              id="wo-transition-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          </div>
          {activeAction === "DONE" && (
            <div className="form-field">
              <label htmlFor="wo-completion-note">Catatan penyelesaian (wajib untuk CM)</label>
              <textarea
                id="wo-completion-note"
                rows={3}
                value={completionNote}
                onChange={(e) => setCompletionNote(e.target.value)}
                maxLength={2000}
              />
            </div>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => void runTransition(activeAction)}
            >
              Konfirmasi
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setActiveAction(null)}
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {showAssign && (
        <form className="asset-panel wo-inline-panel" onSubmit={submitAssign}>
          <h2>Assign Petugas</h2>
          {assignees.length === 0 ? (
            <p className="form-hint">Belum ada Petugas aktif yang eligible untuk gedung ini.</p>
          ) : (
            <div className="form-field">
              <label htmlFor="wo-assignee">Petugas</label>
              <select
                id="wo-assignee"
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
              >
                {assignees.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={busy || assignees.length === 0}>
              Simpan Penugasan
            </button>
            <button type="button" className="secondary-button" onClick={() => setShowAssign(false)}>
              Batal
            </button>
          </div>
        </form>
      )}

      {showTask && (
        <form className="asset-panel wo-inline-panel" onSubmit={submitTask}>
          <h2>Tambah Tugas Checklist</h2>
          <div className="form-field">
            <label htmlFor="wo-new-task">Deskripsi tugas</label>
            <input
              id="wo-new-task"
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              maxLength={500}
              required
            />
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={busy}>
              Tambah
            </button>
            <button type="button" className="secondary-button" onClick={() => setShowTask(false)}>
              Batal
            </button>
          </div>
        </form>
      )}

      {showCorrect && (
        <form className="asset-panel wo-inline-panel" onSubmit={submitCorrection}>
          <h2>Koreksi Work Order</h2>
          <p className="form-hint">
            Status tidak berubah lewat koreksi. Alasan wajib diisi minimal 5 karakter dan tercatat di
            audit.
          </p>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="wo-correct-title">Judul</label>
              <input
                id="wo-correct-title"
                value={correctTitle}
                onChange={(e) => setCorrectTitle(e.target.value)}
                maxLength={120}
                required
              />
            </div>
            <div className="form-field form-field-wide">
              <label htmlFor="wo-correct-desc">Deskripsi</label>
              <textarea
                id="wo-correct-desc"
                rows={3}
                value={correctDescription}
                onChange={(e) => setCorrectDescription(e.target.value)}
                maxLength={2000}
              />
            </div>
            <div className="form-field">
              <label htmlFor="wo-correct-est">Estimasi biaya</label>
              <input
                id="wo-correct-est"
                value={correctEstimated}
                onChange={(e) => setCorrectEstimated(e.target.value)}
                inputMode="decimal"
              />
            </div>
            <div className="form-field">
              <label htmlFor="wo-correct-actual">Biaya aktual</label>
              <input
                id="wo-correct-actual"
                value={correctActual}
                onChange={(e) => setCorrectActual(e.target.value)}
                inputMode="decimal"
              />
            </div>
            <div className="form-field form-field-wide">
              <label htmlFor="wo-correct-reason">Alasan koreksi *</label>
              <textarea
                id="wo-correct-reason"
                rows={2}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                minLength={5}
                maxLength={500}
                required
              />
            </div>
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={busy}>
              Simpan Koreksi
            </button>
            <button type="button" className="secondary-button" onClick={() => setShowCorrect(false)}>
              Batal
            </button>
          </div>
        </form>
      )}

      {permissions.canApprove && myApprovals.length > 0 && (
        <section className="asset-panel wo-inline-panel" aria-labelledby="wo-approval-action-heading">
          <h2 id="wo-approval-action-heading">Keputusan Persetujuan Anda</h2>
          <div className="form-field">
            <label htmlFor="wo-approval-note">Catatan (opsional)</label>
            <textarea
              id="wo-approval-note"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          </div>
          <div className="wo-action-bar">
            {myApprovals.map((approval) => (
              <span key={approval.id} className="wo-action-group">
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy}
                  onClick={() => void decideApproval(approval.requiredRole, "APPROVED")}
                >
                  Setujui ({approval.requiredRole === "BUILDING_MANAGER" ? "BM" : "Chief"})
                </button>
                <button
                  type="button"
                  className="danger-button"
                  disabled={busy}
                  onClick={() => void decideApproval(approval.requiredRole, "REJECTED")}
                >
                  Tolak
                </button>
              </span>
            ))}
          </div>
        </section>
      )}

      {execStatus && (
        <section className="asset-panel wo-inline-panel wr-mobile-form" aria-labelledby="wo-exec-panel-heading">
          <h2 id="wo-exec-panel-heading">Panel Eksekusi Petugas</h2>
          {canExecuteStatus ? (
            <>
              <p className="form-hint">
                Checklist, foto BEFORE/AFTER, lalu Ajukan Selesai. Semua wajib lulus sebelum status
                DONE.
              </p>
              <div className="form-field">
                <label htmlFor="wo-upload-kind">Jenis foto</label>
                <select id="wo-upload-kind" defaultValue="BEFORE">
                  <option value="BEFORE">BEFORE</option>
                  <option value="AFTER">AFTER</option>
                  <option value="OTHER">OTHER</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="wo-upload-file">Ambil / pilih foto</label>
                <input
                  id="wo-upload-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    const kindEl = document.getElementById("wo-upload-kind") as HTMLSelectElement | null;
                    if (file) void uploadAttachment(file, kindEl?.value ?? "BEFORE");
                    e.target.value = "";
                  }}
                />
              </div>
            </>
          ) : (
            <p className="form-hint">Panel eksekusi hanya aktif untuk Petugas yang ditugaskan.</p>
          )}
          {wo.tasks.length > 0 && (
            <ul className="wo-checklist">
              {wo.tasks.map((task) => (
                <li key={task.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={task.isDone}
                      disabled={busy || !canExecuteStatus || !(wo.status === "IN_PROGRESS" || wo.status === "WAITING_PART")}
                      onChange={(e) => void toggleTask(task.id, e.target.checked)}
                    />{" "}
                    <span>
                      {task.seq}. {task.description}
                      {task.isRequired ? " *" : ""}
                    </span>
                  </label>
                  {permissions.canUpdate &&
                    ["OPEN", "ASSIGNED", "IN_PROGRESS", "WAITING_PART"].includes(wo.status) && (
                      <button
                        type="button"
                        className="danger-button"
                        disabled={busy}
                        onClick={() => void deleteTask(task.id)}
                        aria-label={`Hapus tugas ${task.seq}`}
                      >
                        Hapus
                      </button>
                    )}
                </li>
              ))}
            </ul>
          )}
          {wo.attachments.length > 0 && (
            <div className="wr-attachments-grid">
              {wo.attachments.map((att) => (
                <div key={att.id} className="wr-attachment-card">
                  <div className="wr-attachment-info">
                    <a
                      className="wr-attachment-name"
                      href={`${base}/attachments/${att.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {att.kind} · {att.originalName}
                    </a>
                    <span className="wr-attachment-meta">
                      {Math.round(att.sizeBytes / 1024)} KB · {att.uploadedBy.name}
                    </span>
                    {att.uploadedById === permissions.userId && !locked && (
                      <button
                        type="button"
                        className="danger-button"
                        disabled={busy}
                        onClick={() => void removeAttachment(att.id)}
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {permissions.canUpdate && permissions.canExecute === false && wo.status === "ASSIGNED" && (
        <section className="asset-panel wo-inline-panel">
          <h2>Foto / Lampiran Lain</h2>
          <div className="form-field">
            <label htmlFor="wo-other-kind">Jenis</label>
            <select id="wo-other-kind" defaultValue="OTHER">
              <option value="OTHER">OTHER</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="wo-other-file">Unggah lampiran</label>
            <input
              id="wo-other-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadAttachment(file, "OTHER");
                e.target.value = "";
              }}
            />
          </div>
        </section>
      )}
    </div>
  );
}
