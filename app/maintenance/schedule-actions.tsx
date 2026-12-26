"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  PM_FREQUENCY_LABELS,
  PM_FREQUENCY_TYPES,
  PM_PRIORITIES,
  PM_PRIORITY_LABELS,
  type PmFrequencyType,
  type PmPriority,
  type PmScheduleStatus,
} from "@/lib/pm/rules";
import { apiRequest } from "./pm-widgets";
import type { TechnicianOption } from "./schedule-forms";

export function ScheduleActions({
  schedule,
  technicians,
  canUpdate,
  canReschedule,
  canApprove,
  canReject,
}: {
  schedule: {
    id: number;
    updatedAt: string;
    status: PmScheduleStatus;
    frequencyType: PmFrequencyType;
    frequencyValue: number | null;
    priority: PmPriority;
    requiresShutdown: boolean;
    operationalImpact: boolean;
    assignedToId: number | null;
    pendingRequiresChief: boolean;
    pendingRequiresBm: boolean;
    pendingChiefApprovedAt: string | null;
    pendingBmApprovedAt: string | null;
    pendingReason: string | null;
  };
  technicians: TechnicianOption[];
  canUpdate: boolean;
  canReschedule: boolean;
  canApprove: boolean;
  canReject: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [frequencyType, setFrequencyType] = useState<PmFrequencyType>(schedule.frequencyType);

  const editable = schedule.status === "ACTIVE" || schedule.status === "PAUSED";
  const showUpdate = canUpdate && editable;
  const showReschedule = canReschedule && editable;

  async function run(url: string, method: string, body: Record<string, unknown>, label: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await apiRequest(url, method, body);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setSuccess(label);
    router.refresh();
  }

  async function submitUpdate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const assignedRaw = text("assignedToId");
    const freqRaw = text("frequencyValue");
    await run(
      `/api/pm/schedules/${schedule.id}`,
      "PATCH",
      {
        frequencyType,
        frequencyValue: frequencyType === "CUSTOM_DAYS" ? Number.parseInt(freqRaw, 10) : null,
        priority: text("priority"),
        requiresShutdown: fd.get("requiresShutdown") === "on",
        operationalImpact: fd.get("operationalImpact") === "on",
        assignedToId: assignedRaw ? Number.parseInt(assignedRaw, 10) : null,
        reason: text("reason") || null,
        updatedAt: schedule.updatedAt,
      },
      "Perubahan jadwal diproses.",
    );
  }

  async function submitReschedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    await run(
      `/api/pm/schedules/${schedule.id}/reschedule`,
      "POST",
      { nextDue: text("nextDue"), reason: text("reason"), updatedAt: schedule.updatedAt },
      "Reschedule diproses.",
    );
  }

  async function submitApprove(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const note = String(fd.get("note") ?? "").trim();
    await run(
      `/api/pm/schedules/${schedule.id}/approve`,
      "POST",
      { updatedAt: schedule.updatedAt, note: note || null },
      "Persetujuan disimpan.",
    );
  }

  async function submitReject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const reason = String(fd.get("reason") ?? "").trim();
    await run(
      `/api/pm/schedules/${schedule.id}/reject`,
      "POST",
      { updatedAt: schedule.updatedAt, reason },
      "Perubahan ditolak.",
    );
  }

  if (!showUpdate && !showReschedule && !canApprove && !canReject) {
    return null;
  }

  return (
    <div className="pm-action-stack">
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="alert alert-success" role="status">
          {success}
        </div>
      )}

      {schedule.status === "PENDING_APPROVAL" && (canApprove || canReject) && (
        <div className="asset-panel wo-inline-panel">
          <h3>Persetujuan Perubahan</h3>
          <p className="form-hint">
            {schedule.pendingReason ?? "Menunggu persetujuan."} · Chief:{" "}
            {schedule.pendingRequiresChief
              ? schedule.pendingChiefApprovedAt
                ? "disetujui"
                : "menunggu"
              : "tidak diperlukan"}{" "}
            · BM:{" "}
            {schedule.pendingRequiresBm
              ? schedule.pendingBmApprovedAt
                ? "disetujui"
                : "menunggu"
              : "tidak diperlukan"}
          </p>
          {canApprove && (
            <form onSubmit={submitApprove} className="pm-inline-form">
              <div className="form-field">
                <label htmlFor="pm-approve-note">Catatan persetujuan</label>
                <input id="pm-approve-note" name="note" maxLength={500} />
              </div>
              <button type="submit" className="primary-button" disabled={busy}>
                Setujui
              </button>
            </form>
          )}
          {canReject && (
            <form onSubmit={submitReject} className="pm-inline-form">
              <div className="form-field">
                <label htmlFor="pm-reject-reason">Alasan penolakan *</label>
                <input id="pm-reject-reason" name="reason" required maxLength={500} />
              </div>
              <button type="submit" className="danger-button" disabled={busy}>
                Tolak
              </button>
            </form>
          )}
        </div>
      )}

      {showUpdate && (
        <details className="asset-panel wo-inline-panel">
          <summary>Ubah Konfigurasi Jadwal</summary>
          <form onSubmit={submitUpdate} className="pm-inline-form-vertical">
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="pm-upd-freq">Frekuensi</label>
                <select
                  id="pm-upd-freq"
                  value={frequencyType}
                  onChange={(e) => setFrequencyType(e.target.value as PmFrequencyType)}
                >
                  {PM_FREQUENCY_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {PM_FREQUENCY_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              {frequencyType === "CUSTOM_DAYS" && (
                <div className="form-field">
                  <label htmlFor="pm-upd-freq-value">Interval (hari)</label>
                  <input
                    id="pm-upd-freq-value"
                    name="frequencyValue"
                    type="number"
                    min={1}
                    defaultValue={schedule.frequencyValue ?? ""}
                    required
                  />
                </div>
              )}
              <div className="form-field">
                <label htmlFor="pm-upd-priority">Prioritas</label>
                <select id="pm-upd-priority" name="priority" defaultValue={schedule.priority}>
                  {PM_PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>
                      {PM_PRIORITY_LABELS[priority]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="pm-upd-assignee">Teknisi</label>
                <select
                  id="pm-upd-assignee"
                  name="assignedToId"
                  defaultValue={schedule.assignedToId ?? ""}
                >
                  <option value="">Belum ditugaskan</option>
                  {technicians.map((tech) => (
                    <option key={tech.id} value={tech.id}>
                      {tech.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field wr-check-field">
                <label htmlFor="pm-upd-shutdown">
                  <input
                    id="pm-upd-shutdown"
                    name="requiresShutdown"
                    type="checkbox"
                    defaultChecked={schedule.requiresShutdown}
                  />{" "}
                  Perlu shutdown
                </label>
              </div>
              <div className="form-field wr-check-field">
                <label htmlFor="pm-upd-impact">
                  <input
                    id="pm-upd-impact"
                    name="operationalImpact"
                    type="checkbox"
                    defaultChecked={schedule.operationalImpact}
                  />{" "}
                  Berdampak operasional
                </label>
              </div>
              <div className="form-field form-field-wide">
                <label htmlFor="pm-upd-reason">Alasan perubahan</label>
                <input id="pm-upd-reason" name="reason" maxLength={500} />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="primary-button" disabled={busy}>
                Simpan Perubahan
              </button>
            </div>
          </form>
        </details>
      )}

      {showReschedule && (
        <details className="asset-panel wo-inline-panel">
          <summary>Reschedule Jadwal</summary>
          <form onSubmit={submitReschedule} className="pm-inline-form-vertical">
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="pm-resched-date">Tanggal baru (WIB) *</label>
                <input id="pm-resched-date" name="nextDue" type="date" required />
              </div>
              <div className="form-field form-field-wide">
                <label htmlFor="pm-resched-reason">Alasan reschedule *</label>
                <input id="pm-resched-reason" name="reason" required maxLength={500} />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="primary-button" disabled={busy}>
                Ajukan Reschedule
              </button>
            </div>
          </form>
        </details>
      )}
    </div>
  );
}
