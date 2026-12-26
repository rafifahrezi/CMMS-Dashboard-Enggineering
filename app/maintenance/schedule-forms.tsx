"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  PM_FREQUENCY_LABELS,
  PM_FREQUENCY_TYPES,
  PM_PRIORITIES,
  PM_PRIORITY_LABELS,
  type PmFrequencyType,
} from "@/lib/pm/rules";
import { apiRequest } from "./pm-widgets";

export type ScheduleTemplateOption = {
  id: number;
  code: string;
  name: string;
  version: number;
  equipmentTypeId: number;
  equipmentTypeName: string;
  requiresShutdown: boolean;
  operationalImpact: boolean;
  priority: string;
};

export type ScheduleAssetOption = {
  id: number;
  code: string;
  name: string;
  buildingId: number;
  buildingName: string;
  equipmentTypeId: number;
  equipmentTypeName: string;
};

export type TechnicianOption = { id: number; name: string };

export function ScheduleCreateForm({
  templates,
  assets,
  technicians,
}: {
  templates: ScheduleTemplateOption[];
  assets: ScheduleAssetOption[];
  technicians: TechnicianOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [frequencyType, setFrequencyType] = useState<PmFrequencyType>("MONTHLY");
  const [templateId, setTemplateId] = useState("");

  const selectedTemplate = templates.find((t) => String(t.id) === templateId);
  const matchingAssets = selectedTemplate
    ? assets.filter((asset) => asset.equipmentTypeId === selectedTemplate.equipmentTypeId)
    : [];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fd = new FormData(event.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const frequencyRaw = text("frequencyValue");
    const assignedRaw = text("assignedToId");
    const payload: Record<string, unknown> = {
      templateId: Number.parseInt(text("templateId"), 10),
      assetId: Number.parseInt(text("assetId"), 10),
      frequencyType,
      frequencyValue: frequencyType === "CUSTOM_DAYS" ? Number.parseInt(frequencyRaw, 10) : null,
      nextDue: text("nextDue"),
      priority: text("priority") || "MEDIUM",
      requiresShutdown: fd.get("requiresShutdown") === "on",
      operationalImpact: fd.get("operationalImpact") === "on",
      assignedToId: assignedRaw ? Number.parseInt(assignedRaw, 10) : null,
      reason: text("reason") || null,
    };
    setBusy(true);
    setError(null);
    const result = await apiRequest("/api/pm/schedules", "POST", payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const data = result.data as { id?: number } | undefined;
    if (data?.id) router.push(`/maintenance/schedules/${data.id}`);
    else router.refresh();
  }

  if (templates.length === 0 || assets.length === 0) {
    return (
      <div className="asset-panel wr-empty">
        <strong>Belum dapat membuat jadwal</strong>
        <p>
          {templates.length === 0
            ? "Belum ada template PUBLISHED. Publish template terlebih dahulu."
            : "Belum ada aset ACTIVE dalam scope Anda."}
        </p>
      </div>
    );
  }

  return (
    <details className="asset-panel pm-collapsible">
      <summary>+ Buat Jadwal PM</summary>
      <form className="asset-form wr-mobile-form" onSubmit={submit}>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="pm-sched-template">Template (PUBLISHED) *</label>
            <select
              id="pm-sched-template"
              name="templateId"
              required
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              <option value="" disabled>
                Pilih template
              </option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.code} v{template.version} — {template.name} (
                  {template.equipmentTypeName})
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="pm-sched-asset">Aset ACTIVE *</label>
            <select id="pm-sched-asset" name="assetId" required defaultValue="">
              <option value="" disabled>
                {selectedTemplate
                  ? `Pilih aset ${selectedTemplate.equipmentTypeName}`
                  : "Pilih template terlebih dahulu"}
              </option>
              {matchingAssets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.code} — {asset.name} · {asset.buildingName}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="pm-sched-freq">Frekuensi *</label>
            <select
              id="pm-sched-freq"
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
              <label htmlFor="pm-sched-freq-value">Interval (hari) *</label>
              <input
                id="pm-sched-freq-value"
                name="frequencyValue"
                type="number"
                min={1}
                required
              />
            </div>
          )}
          <div className="form-field">
            <label htmlFor="pm-sched-due">Jadwal Berikutnya (WIB) *</label>
            <input id="pm-sched-due" name="nextDue" type="date" required />
          </div>
          <div className="form-field">
            <label htmlFor="pm-sched-priority">Prioritas</label>
            <select
              id="pm-sched-priority"
              name="priority"
              defaultValue={selectedTemplate?.priority ?? "MEDIUM"}
              key={selectedTemplate?.id ?? "none"}
            >
              {PM_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {PM_PRIORITY_LABELS[priority]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="pm-sched-assignee">Teknisi (opsional)</label>
            <select id="pm-sched-assignee" name="assignedToId" defaultValue="">
              <option value="">Belum ditugaskan</option>
              {technicians.map((tech) => (
                <option key={tech.id} value={tech.id}>
                  {tech.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field wr-check-field">
            <label htmlFor="pm-sched-shutdown">
              <input
                id="pm-sched-shutdown"
                name="requiresShutdown"
                type="checkbox"
                defaultChecked={selectedTemplate?.requiresShutdown ?? false}
                key={`shutdown-${selectedTemplate?.id ?? "none"}`}
              />{" "}
              Perlu shutdown
            </label>
          </div>
          <div className="form-field wr-check-field">
            <label htmlFor="pm-sched-impact">
              <input
                id="pm-sched-impact"
                name="operationalImpact"
                type="checkbox"
                defaultChecked={selectedTemplate?.operationalImpact ?? false}
                key={`impact-${selectedTemplate?.id ?? "none"}`}
              />{" "}
              Berdampak operasional
            </label>
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="pm-sched-reason">Catatan pengajuan</label>
            <textarea id="pm-sched-reason" name="reason" rows={2} maxLength={500} />
            <small className="form-hint">
              Supervisor atau jadwal berdampak operasional/shutdown akan berstatus PENDING_APPROVAL.
            </small>
          </div>
        </div>
        <div className="form-actions">
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan Jadwal"}
          </button>
        </div>
      </form>
    </details>
  );
}
