"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  PM_CHECKLIST_ITEM_TYPES,
  PM_CHECKLIST_ITEM_TYPE_LABELS,
  PM_MAINTENANCE_TYPES,
  PM_MAINTENANCE_TYPE_LABELS,
  PM_PRIORITIES,
  PM_PRIORITY_LABELS,
  PM_TEMPLATE_STATUS_LABELS,
  type PmChecklistItemType,
  type PmTemplateStatus,
} from "@/lib/pm/rules";
import { apiRequest } from "./pm-widgets";

type TemplateItemDraft = {
  title: string;
  instructions: string;
  itemType: PmChecklistItemType;
  isRequired: boolean;
  unit: string;
  minValue: string;
  maxValue: string;
  expectedObservation: string;
  safetyInstruction: string;
};

export type TemplateEditorInitial = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  equipmentTypeId: number;
  maintenanceType: string;
  priority: string;
  estimatedDuration: number | null;
  requiresShutdown: boolean;
  operationalImpact: boolean;
  instructions: string | null;
  safetyInstructions: string | null;
  status: string;
  updatedAt: string;
  items: {
    title: string;
    instructions: string | null;
    itemType: string;
    isRequired: boolean;
    unit: string | null;
    minValue: string | null;
    maxValue: string | null;
    expectedObservation: string | null;
    safetyInstruction: string | null;
  }[];
};

function emptyItem(): TemplateItemDraft {
  return {
    title: "",
    instructions: "",
    itemType: "PASS_FAIL",
    isRequired: true,
    unit: "",
    minValue: "",
    maxValue: "",
    expectedObservation: "",
    safetyInstruction: "",
  };
}

export function TemplateEditor({
  mode,
  initial,
  equipmentTypes,
}: {
  mode: "create" | "edit";
  initial?: TemplateEditorInitial;
  equipmentTypes: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [items, setItems] = useState<TemplateItemDraft[]>(
    initial
      ? initial.items.map((item) => ({
          title: item.title,
          instructions: item.instructions ?? "",
          itemType: item.itemType as PmChecklistItemType,
          isRequired: item.isRequired,
          unit: item.unit ?? "",
          minValue: item.minValue ?? "",
          maxValue: item.maxValue ?? "",
          expectedObservation: item.expectedObservation ?? "",
          safetyInstruction: item.safetyInstruction ?? "",
        }))
      : [emptyItem()],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readOnly = mode === "edit" && initial?.status !== "DRAFT";

  function updateItem(index: number, patch: Partial<TemplateItemDraft>) {
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function moveItem(index: number, direction: -1 | 1) {
    setItems((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || readOnly) return;
    const fd = new FormData(event.currentTarget);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const durationRaw = text("estimatedDuration");
    const payload: Record<string, unknown> = {
      name: text("name"),
      description: text("description") || null,
      equipmentTypeId: Number.parseInt(text("equipmentTypeId"), 10),
      maintenanceType: text("maintenanceType"),
      priority: text("priority"),
      estimatedDuration: durationRaw ? Number.parseInt(durationRaw, 10) : null,
      requiresShutdown: fd.get("requiresShutdown") === "on",
      operationalImpact: fd.get("operationalImpact") === "on",
      instructions: text("instructions") || null,
      safetyInstructions: text("safetyInstructions") || null,
      items: items.map((item) => ({
        title: item.title.trim(),
        instructions: item.instructions.trim() || null,
        itemType: item.itemType,
        isRequired: item.isRequired,
        unit: item.unit.trim() || null,
        minValue: item.minValue.trim() || null,
        maxValue: item.maxValue.trim() || null,
        expectedObservation: item.expectedObservation.trim() || null,
        safetyInstruction: item.safetyInstruction.trim() || null,
      })),
    };
    if (mode === "create") {
      payload.code = text("code");
    } else if (initial) {
      payload.updatedAt = initial.updatedAt;
    }
    setBusy(true);
    setError(null);
    const result =
      mode === "create"
        ? await apiRequest("/api/pm/templates", "POST", payload)
        : await apiRequest(`/api/pm/templates/${initial?.id}`, "PATCH", payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const data = result.data as { id?: number } | undefined;
    router.push(`/maintenance/templates/${data?.id ?? initial?.id}`);
    router.refresh();
  }

  return (
    <form className="asset-panel asset-form wr-mobile-form" onSubmit={submit}>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {readOnly && (
        <div className="alert alert-info">
          Template berstatus{" "}
          {initial ? PM_TEMPLATE_STATUS_LABELS[initial.status as PmTemplateStatus] : ""} dan
          immutable. Buat versi baru untuk mengubah checklist.
        </div>
      )}
      <fieldset className="form-section" disabled={readOnly}>
        <legend>Identitas Template</legend>
        <div className="form-grid">
          {mode === "create" && (
            <div className="form-field">
              <label htmlFor="pm-code">Kode Template *</label>
              <input
                id="pm-code"
                name="code"
                required
                minLength={2}
                maxLength={30}
                placeholder="PM-AC-MONTHLY"
              />
            </div>
          )}
          <div className="form-field">
            <label htmlFor="pm-name">Nama Template *</label>
            <input
              id="pm-name"
              name="name"
              required
              minLength={3}
              maxLength={120}
              defaultValue={initial?.name ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="pm-equipment-type">Equipment Type *</label>
            <select
              id="pm-equipment-type"
              name="equipmentTypeId"
              required
              defaultValue={initial?.equipmentTypeId ?? ""}
            >
              <option value="" disabled>
                Pilih equipment type
              </option>
              {equipmentTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="pm-maintenance-type">Tipe Maintenance</label>
            <select
              id="pm-maintenance-type"
              name="maintenanceType"
              defaultValue={initial?.maintenanceType ?? "PREVENTIVE"}
            >
              {PM_MAINTENANCE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {PM_MAINTENANCE_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="pm-priority">Prioritas</label>
            <select id="pm-priority" name="priority" defaultValue={initial?.priority ?? "MEDIUM"}>
              {PM_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {PM_PRIORITY_LABELS[priority]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="pm-duration">Estimasi durasi (menit)</label>
            <input
              id="pm-duration"
              name="estimatedDuration"
              type="number"
              min={1}
              defaultValue={initial?.estimatedDuration ?? ""}
            />
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="pm-description">Deskripsi</label>
            <textarea
              id="pm-description"
              name="description"
              rows={2}
              maxLength={2000}
              defaultValue={initial?.description ?? ""}
            />
          </div>
          <div className="form-field wr-check-field">
            <label htmlFor="pm-shutdown">
              <input
                id="pm-shutdown"
                name="requiresShutdown"
                type="checkbox"
                defaultChecked={initial?.requiresShutdown ?? false}
              />{" "}
              Perlu shutdown
            </label>
          </div>
          <div className="form-field wr-check-field">
            <label htmlFor="pm-impact">
              <input
                id="pm-impact"
                name="operationalImpact"
                type="checkbox"
                defaultChecked={initial?.operationalImpact ?? false}
              />{" "}
              Berdampak operasional
            </label>
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="pm-instructions">Instruksi umum</label>
            <textarea
              id="pm-instructions"
              name="instructions"
              rows={3}
              maxLength={4000}
              defaultValue={initial?.instructions ?? ""}
            />
          </div>
          <div className="form-field form-field-wide">
            <label htmlFor="pm-safety">Instruksi keselamatan</label>
            <textarea
              id="pm-safety"
              name="safetyInstructions"
              rows={2}
              maxLength={4000}
              defaultValue={initial?.safetyInstructions ?? ""}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="form-section" disabled={readOnly}>
        <legend>Checklist Items ({items.length})</legend>
        <div className="pm-item-list">
          {items.map((item, index) => (
            <div className="pm-item-card" key={index}>
              <div className="pm-item-head">
                <strong>Item {index + 1}</strong>
                {!readOnly && (
                  <div className="pm-item-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => moveItem(index, -1)}
                      disabled={index === 0}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => moveItem(index, 1)}
                      disabled={index === items.length - 1}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() =>
                        setItems((current) => current.filter((_, i) => i !== index))
                      }
                      disabled={items.length <= 1}
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>
              <div className="form-grid">
                <div className="form-field form-field-wide">
                  <label htmlFor={`item-title-${index}`}>Judul item *</label>
                  <input
                    id={`item-title-${index}`}
                    value={item.title}
                    onChange={(e) => updateItem(index, { title: e.target.value })}
                    required
                    maxLength={200}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor={`item-type-${index}`}>Tipe</label>
                  <select
                    id={`item-type-${index}`}
                    value={item.itemType}
                    onChange={(e) =>
                      updateItem(index, { itemType: e.target.value as PmChecklistItemType })
                    }
                  >
                    {PM_CHECKLIST_ITEM_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {PM_CHECKLIST_ITEM_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field wr-check-field">
                  <label htmlFor={`item-required-${index}`}>
                    <input
                      id={`item-required-${index}`}
                      type="checkbox"
                      checked={item.isRequired}
                      onChange={(e) => updateItem(index, { isRequired: e.target.checked })}
                    />{" "}
                    Wajib
                  </label>
                </div>
                <div className="form-field form-field-wide">
                  <label htmlFor={`item-instructions-${index}`}>Instruksi</label>
                  <textarea
                    id={`item-instructions-${index}`}
                    rows={2}
                    value={item.instructions}
                    onChange={(e) => updateItem(index, { instructions: e.target.value })}
                    maxLength={2000}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor={`item-unit-${index}`}>Satuan</label>
                  <input
                    id={`item-unit-${index}`}
                    value={item.unit}
                    onChange={(e) => updateItem(index, { unit: e.target.value })}
                    maxLength={50}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor={`item-min-${index}`}>Min</label>
                  <input
                    id={`item-min-${index}`}
                    value={item.minValue}
                    onChange={(e) => updateItem(index, { minValue: e.target.value })}
                    inputMode="decimal"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor={`item-max-${index}`}>Max</label>
                  <input
                    id={`item-max-${index}`}
                    value={item.maxValue}
                    onChange={(e) => updateItem(index, { maxValue: e.target.value })}
                    inputMode="decimal"
                  />
                </div>
                <div className="form-field form-field-wide">
                  <label htmlFor={`item-expected-${index}`}>Ekspektasi observasi</label>
                  <input
                    id={`item-expected-${index}`}
                    value={item.expectedObservation}
                    onChange={(e) => updateItem(index, { expectedObservation: e.target.value })}
                    maxLength={500}
                  />
                </div>
                <div className="form-field form-field-wide">
                  <label htmlFor={`item-safety-${index}`}>Instruksi keselamatan item</label>
                  <input
                    id={`item-safety-${index}`}
                    value={item.safetyInstruction}
                    onChange={(e) => updateItem(index, { safetyInstruction: e.target.value })}
                    maxLength={500}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        {!readOnly && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => setItems((current) => [...current, emptyItem()])}
            disabled={items.length >= 100}
          >
            + Tambah Item
          </button>
        )}
      </fieldset>

      {!readOnly && (
        <div className="form-actions">
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Menyimpan..." : mode === "create" ? "Simpan Draft" : "Simpan Perubahan"}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => router.back()}
            disabled={busy}
          >
            Batal
          </button>
        </div>
      )}
    </form>
  );
}
