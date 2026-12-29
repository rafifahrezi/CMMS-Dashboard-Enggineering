"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PRIORITY_LABELS, type WoPriority, type WoType } from "@/lib/work-orders/rules";
import {
  buildWoCreatePayload,
  emptyWoCreateForm,
  formErrorsFromZod,
  formatRupiah,
  formatWibLabel,
  sanitizeRupiah,
  woCreateFormSchema,
  type WoCreateFormErrors,
  type WoCreateFormValues,
} from "./create-form-schema";

type AssetOption = {
  id: number;
  assetCode: string;
  assetName: string;
  status: string;
  building?: { name?: string } | null;
  floor?: { name?: string } | null;
  room?: { name?: string } | null;
};

const SELECTABLE_STATUSES = new Set(["ACTIVE", "OUT_OF_SERVICE"]);

const TYPE_OPTIONS: { value: WoType; label: string }[] = [
  { value: "CM", label: "CM (Corrective Maintenance)" },
  { value: "PM", label: "PM (Preventive Maintenance)" },
  { value: "INSPECTION", label: "INSPECTION (Inspection)" },
];

const PRIORITY_OPTIONS: { value: WoPriority; label: string; dot: string }[] = [
  { value: "LOW", label: PRIORITY_LABELS.LOW, dot: "#64748B" },
  { value: "MEDIUM", label: PRIORITY_LABELS.MEDIUM, dot: "#0284C7" },
  { value: "HIGH", label: PRIORITY_LABELS.HIGH, dot: "#D97706" },
  { value: "CRITICAL", label: PRIORITY_LABELS.CRITICAL, dot: "#DC2626" },
];

const ERROR_LABELS: Record<string, string> = {
  FORBIDDEN: "Anda tidak memiliki izin untuk membuat Work Order.",
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  ASSET_NOT_SELECTABLE: "Aset tidak dapat dipilih atau berada di luar scope Anda.",
  ASSET_REQUIRED: "Aset wajib dipilih.",
  NETWORK_ERROR: "Gagal menghubungi server.",
};

function assetLabel(asset: AssetOption): string {
  return `${asset.assetCode} — ${asset.assetName}`;
}

function buildingSnapshot(asset: AssetOption): string {
  const parts = [
    asset.building?.name,
    asset.floor?.name ? `Lt. ${asset.floor.name}` : null,
    asset.room?.name,
  ].filter(Boolean);
  return parts.join(" • ");
}

function selectable(asset: AssetOption): boolean {
  return SELECTABLE_STATUSES.has(asset.status);
}

export default function CreateWorkOrderForm() {
  const router = useRouter();
  const [values, setValues] = useState<WoCreateFormValues>(emptyWoCreateForm);
  const [errors, setErrors] = useState<WoCreateFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<AssetOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [assetLoadError, setAssetLoadError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      setLoadingAssets(true);
      setAssetLoadError(null);
      const params = new URLSearchParams({ pageSize: "100", sort: "assetCode", order: "asc" });
      const term = query.trim();
      if (term) params.set("q", term);
      fetch(`/api/assets?${params.toString()}`, { cache: "no-store" })
        .then(async (response) => {
          const json: unknown = await response.json().catch(() => null);
          if (!alive) return;
          const data =
            json && typeof json === "object" ? (json as { data?: unknown }).data : null;
          setOptions(
            Array.isArray(data) ? (data as AssetOption[]).filter(selectable) : [],
          );
        })
        .catch(() => {
          if (!alive) return;
          setOptions([]);
          setAssetLoadError("Gagal memuat aset.");
        })
        .finally(() => {
          if (alive) setLoadingAssets(false);
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  function update(patch: Partial<WoCreateFormValues>) {
    setValues((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(patch) as (keyof WoCreateFormValues)[]) {
        if (key !== "flags") delete next[key];
      }
      return next;
    });
  }

  function updateFlags(patch: Partial<WoCreateFormValues["flags"]>) {
    update({ flags: { ...values.flags, ...patch } });
  }

  function selectAsset(asset: AssetOption) {
    update({
      assetId: asset.id,
      assetLabel: assetLabel(asset),
      buildingSnapshot: buildingSnapshot(asset),
    });
    setQuery(assetLabel(asset));
    setOpen(false);
  }

  function onQueryChange(text: string) {
    setQuery(text);
    setOpen(true);
    setActiveIndex(0);
    if (values.assetId !== null) {
      update({ assetId: null, assetLabel: "", buildingSnapshot: "" });
    }
  }

  function onComboboxKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      if (options.length > 0) {
        setActiveIndex((index) => Math.min(index + 1, options.length - 1));
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      const active = options[activeIndex];
      if (open && loadingAssets === false && active) {
        event.preventDefault();
        selectAsset(active);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const parsed = woCreateFormSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(formErrorsFromZod(parsed.error));
      setSubmitError(null);
      return;
    }
    setErrors({});
    setSubmitError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/work-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildWoCreatePayload(parsed.data)),
      });
      const json: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const body =
          json && typeof json === "object"
            ? (json as { error?: { code?: string; message?: string } })
            : null;
        const code = body?.error?.code ?? "";
        setSubmitError(
          body?.error?.message ?? ERROR_LABELS[code] ?? "Gagal menyimpan Work Order.",
        );
        return;
      }
      const created =
        json && typeof json === "object"
          ? (json as { data?: { id?: number } }).data
          : undefined;
      if (created?.id) {
        router.push(`/work-order/${created.id}`);
        router.refresh();
      } else {
        router.push("/work-order");
      }
    } catch {
      setSubmitError(ERROR_LABELS.NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="wo-create-form" onSubmit={handleSubmit} noValidate aria-busy={busy}>
      {submitError && (
        <div className="wo-create-alert" role="alert">
          {submitError}
        </div>
      )}

      <div className="wo-field">
        <label htmlFor="wo-type">
          Tipe WO <span className="wo-req">*</span>
        </label>
        <select
          id="wo-type"
          value={values.woType}
          onChange={(event) => update({ woType: event.target.value as WoType })}
          disabled={busy}
          aria-invalid={Boolean(errors.woType)}
        >
          {TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {errors.woType && <p className="wo-field-error">{errors.woType}</p>}
      </div>

      <div className="wo-field">
        <label htmlFor="wo-asset">
          Aset (hanya SELECTABLE) <span className="wo-req">*</span>
        </label>
        <div className="wo-combobox">
          <input
            id="wo-asset"
            role="combobox"
            aria-expanded={open}
            aria-controls="wo-asset-listbox"
            aria-autocomplete="list"
            aria-invalid={Boolean(errors.assetId)}
            autoComplete="off"
            placeholder="Cari kode atau nama aset..."
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onComboboxKeyDown}
            disabled={busy}
          />
          {open && (
            <ul className="wo-combobox-list" id="wo-asset-listbox" role="listbox">
              {loadingAssets && <li className="wo-combobox-empty">Memuat aset...</li>}
              {!loadingAssets && assetLoadError && (
                <li className="wo-combobox-empty">{assetLoadError}</li>
              )}
              {!loadingAssets && !assetLoadError && options.length === 0 && (
                <li className="wo-combobox-empty">
                  Tidak ada aset SELECTABLE dalam scope Anda.
                </li>
              )}
              {!loadingAssets &&
                !assetLoadError &&
                options.map((asset, index) => (
                  <li
                    key={asset.id}
                    role="option"
                    aria-selected={asset.id === values.assetId}
                    className={index === activeIndex ? "is-active" : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectAsset(asset)}
                  >
                    <span className="wo-option-main">{assetLabel(asset)}</span>
                    <span className="wo-option-meta">
                      {asset.status} • {buildingSnapshot(asset)}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </div>
        {errors.assetId && <p className="wo-field-error">{errors.assetId}</p>}
        {values.assetId !== null && (
          <div className="wo-snapshot" aria-live="polite">
            <span className="wo-snapshot-label">Building snapshot</span>
            <span className="wo-snapshot-value">{values.buildingSnapshot || "—"}</span>
            <span className="wo-snapshot-hint">
              Otomatis dari aset terpilih; building WO dihitung server dari aset.
            </span>
          </div>
        )}
      </div>

      <div className="wo-field">
        <label htmlFor="wo-title">
          Judul Pekerjaan <span className="wo-req">*</span>
        </label>
        <input
          id="wo-title"
          value={values.title}
          onChange={(event) => update({ title: event.target.value })}
          maxLength={120}
          autoComplete="off"
          placeholder="Perbaikan kebocoran pipa drain AC"
          aria-invalid={Boolean(errors.title)}
          disabled={busy}
        />
        {errors.title && <p className="wo-field-error">{errors.title}</p>}
      </div>

      <fieldset className="wo-field wo-fieldset">
        <legend>
          Prioritas <span className="wo-req">*</span>
        </legend>
        <div className="wo-segment">
          {PRIORITY_OPTIONS.map((option) => (
            <label key={option.value} className="wo-segment-option">
              <input
                type="radio"
                name="wo-priority"
                value={option.value}
                checked={values.priority === option.value}
                onChange={() => update({ priority: option.value })}
                disabled={busy}
              />
              <span
                className="wo-segment-dot"
                style={{ background: option.dot }}
                aria-hidden="true"
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        {errors.priority && <p className="wo-field-error">{errors.priority}</p>}
      </fieldset>

      <div className="wo-field">
        <label htmlFor="wo-due">Jatuh Tempo (WIB)</label>
        <input
          id="wo-due"
          type="datetime-local"
          value={values.dueDate}
          onChange={(event) => update({ dueDate: event.target.value })}
          aria-invalid={Boolean(errors.dueDate)}
          aria-describedby="wo-due-hint"
          disabled={busy}
        />
        <p className="wo-hint" id="wo-due-hint">
          {values.dueDate ? formatWibLabel(values.dueDate) : "Zona waktu WIB (UTC+7)."}
        </p>
        {errors.dueDate && <p className="wo-field-error">{errors.dueDate}</p>}
      </div>

      <div className="wo-field">
        <label htmlFor="wo-cost">Estimasi Biaya (Rp)</label>
        <div className="wo-money">
          <span className="wo-money-prefix" aria-hidden="true">
            Rp
          </span>
          <input
            id="wo-cost"
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            value={formatRupiah(values.estimatedCost)}
            onChange={(event) => update({ estimatedCost: sanitizeRupiah(event.target.value) })}
            aria-invalid={Boolean(errors.estimatedCost)}
            aria-describedby="wo-cost-hint"
            disabled={busy}
          />
        </div>
        <p className="wo-hint" id="wo-cost-hint">
          Angka non-negatif; pemisah ribuan otomatis.
        </p>
        {errors.estimatedCost && <p className="wo-field-error">{errors.estimatedCost}</p>}
      </div>

      <fieldset className="wo-field wo-fieldset">
        <legend>Flag Khusus</legend>
        <div className="wo-flags">
          <label className="wo-check">
            <input
              type="checkbox"
              checked={values.flags.isEmergency}
              onChange={(event) => updateFlags({ isEmergency: event.target.checked })}
              disabled={busy}
            />
            Darurat (Emergency)
          </label>
          <label className="wo-check">
            <input
              type="checkbox"
              checked={values.flags.requiresShutdown}
              onChange={(event) => updateFlags({ requiresShutdown: event.target.checked })}
              disabled={busy}
            />
            Butuh Shutdown
          </label>
        </div>
      </fieldset>

      <div className="wo-create-footer">
        <Link href="/work-order" className="wo-btn wo-btn-secondary">
          Batal
        </Link>
        <button type="submit" className="wo-btn wo-btn-primary" disabled={busy}>
          {busy && <span className="wo-spinner" aria-hidden="true" />}
          {busy ? "Menyimpan..." : "Simpan Work Order"}
        </button>
      </div>
    </form>
  );
}
