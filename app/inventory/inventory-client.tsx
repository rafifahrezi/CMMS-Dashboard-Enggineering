"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  INVENTORY_ITEM_TYPES,
  INVENTORY_ITEM_TYPE_LABELS,
  type InventoryItemType,
} from "@/lib/inventory/rules";
import type {
  InventoryBuildingOption,
  InventoryEquipmentTypeOption,
  InventoryPartOption,
} from "@/lib/inventory/page-data";

const ERROR_LABELS: Record<string, string> = {
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  NOT_FOUND: "Data tidak ditemukan atau berada di luar scope akses Anda.",
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  DUPLICATE_CODE: "Kode atau barcode part sudah digunakan.",
  INSUFFICIENT_STOCK: "Stok tidak mencukupi.",
  PART_INACTIVE: "Part tidak aktif.",
  INVALID_STATE: "Status data tidak mengizinkan tindakan ini.",
  STALE: "Data telah diperbarui pengguna lain. Muat ulang data.",
  APPROVAL_NOT_PENDING: "Data sudah diputuskan.",
  SELF_APPROVAL: "Pemohon tidak dapat menyetujui transaksinya sendiri.",
  WRONG_APPROVER_ROLE: "Role Anda tidak berwenang untuk tahap ini.",
  IDEMPOTENCY_CONFLICT: "Transaksi dengan kunci yang sama sudah tercatat.",
  NETWORK_ERROR: "Gagal menghubungi server.",
};

type ApiFailure = { ok: false; code: string; message: string; details?: Record<string, unknown> };
type ApiResult = { ok: true; data: unknown } | ApiFailure;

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
          ? (json as { error?: string | { code?: string; message?: string; details?: Record<string, unknown> }; message?: string })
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

function text(fd: FormData, name: string): string {
  return String(fd.get(name) ?? "").trim();
}

function intOrNull(raw: string): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      {message}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Part create/edit
// ---------------------------------------------------------------------------

export type PartFormValue = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  category: string | null;
  itemType: InventoryItemType;
  unit: string;
  brand: string | null;
  partNumber: string | null;
  minStock: number;
  maxStock: number | null;
  reorderPoint: number | null;
  defaultBuildingId: number | null;
  storageLocation: string | null;
  unitCost: string | null;
  barcode: string | null;
  isActive: boolean;
  updatedAt: string;
  equipmentTypes: { id: number }[];
};

export function PartForm({
  part,
  buildings,
  equipmentTypes,
}: {
  part?: PartFormValue;
  buildings: InventoryBuildingOption[];
  equipmentTypes: InventoryEquipmentTypeOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = Boolean(part);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fd = new FormData(event.currentTarget);
    const minStockRaw = text(fd, "minStock");
    const payload: Record<string, unknown> = {
      name: text(fd, "name"),
      description: text(fd, "description") || null,
      category: text(fd, "category") || null,
      itemType: text(fd, "itemType") || "SPARE_PART",
      unit: text(fd, "unit"),
      brand: text(fd, "brand") || null,
      partNumber: text(fd, "partNumber") || null,
      minStock: minStockRaw ? Number.parseInt(minStockRaw, 10) : 0,
      maxStock: intOrNull(text(fd, "maxStock")),
      reorderPoint: intOrNull(text(fd, "reorderPoint")),
      defaultBuildingId: intOrNull(text(fd, "defaultBuildingId")),
      storageLocation: text(fd, "storageLocation") || null,
      unitCost: text(fd, "unitCost") || null,
      barcode: text(fd, "barcode") || null,
      equipmentTypeIds: fd.getAll("equipmentTypeIds").map((v) => Number.parseInt(String(v), 10)),
    };
    if (editing && part) {
      payload.isActive = fd.get("isActive") === "on";
      payload.updatedAt = part.updatedAt;
    } else {
      payload.code = text(fd, "code");
    }
    setBusy(true);
    setError(null);
    const result = await apiRequest(
      editing && part ? `/api/inventory/parts/${part.id}` : "/api/inventory/parts",
      editing ? "PATCH" : "POST",
      payload,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const data = result.data as { id?: number } | undefined;
    if (editing && part) router.push(`/inventory/parts/${part.id}`);
    else if (data?.id) router.push(`/inventory/parts/${data.id}`);
    else router.push("/inventory/parts");
    router.refresh();
  }

  return (
    <form className="asset-panel asset-form wr-mobile-form" onSubmit={submit}>
      <FieldError message={error} />
      <div className="form-grid">
        {!editing && (
          <div className="form-field">
            <label htmlFor="inv-part-code">Kode Part *</label>
            <input id="inv-part-code" name="code" required maxLength={40} placeholder="SP-001" />
          </div>
        )}
        <div className="form-field">
          <label htmlFor="inv-part-name">Nama *</label>
          <input id="inv-part-name" name="name" required maxLength={160} defaultValue={part?.name ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-category">Kategori</label>
          <input id="inv-part-category" name="category" maxLength={80} defaultValue={part?.category ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-type">Tipe Item *</label>
          <select id="inv-part-type" name="itemType" defaultValue={part?.itemType ?? "SPARE_PART"}>
            {INVENTORY_ITEM_TYPES.map((type) => (
              <option key={type} value={type}>
                {INVENTORY_ITEM_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-unit">Satuan *</label>
          <input id="inv-part-unit" name="unit" required maxLength={30} defaultValue={part?.unit ?? "pcs"} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-brand">Merk</label>
          <input id="inv-part-brand" name="brand" maxLength={80} defaultValue={part?.brand ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-number">Part Number</label>
          <input id="inv-part-number" name="partNumber" maxLength={100} defaultValue={part?.partNumber ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-barcode">Barcode</label>
          <input id="inv-part-barcode" name="barcode" maxLength={100} defaultValue={part?.barcode ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-min">Min Stock</label>
          <input id="inv-part-min" name="minStock" type="number" min="0" defaultValue={part?.minStock ?? 0} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-max">Max Stock</label>
          <input id="inv-part-max" name="maxStock" type="number" min="0" defaultValue={part?.maxStock ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-reorder">Reorder Point</label>
          <input id="inv-part-reorder" name="reorderPoint" type="number" min="0" defaultValue={part?.reorderPoint ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-building">Gedung Default</label>
          <select id="inv-part-building" name="defaultBuildingId" defaultValue={part?.defaultBuildingId ?? ""}>
            <option value="">— Tidak ada —</option>
            {buildings.map((building) => (
              <option key={building.id} value={building.id}>
                {building.code} — {building.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-location">Lokasi Penyimpanan</label>
          <input id="inv-part-location" name="storageLocation" maxLength={120} defaultValue={part?.storageLocation ?? ""} />
        </div>
        <div className="form-field">
          <label htmlFor="inv-part-cost">Unit Cost (Rp)</label>
          <input id="inv-part-cost" name="unitCost" inputMode="decimal" placeholder="0.00" defaultValue={part?.unitCost ?? ""} />
        </div>
        <div className="form-field form-field-full">
          <label htmlFor="inv-part-desc">Deskripsi</label>
          <textarea id="inv-part-desc" name="description" rows={2} maxLength={2000} defaultValue={part?.description ?? ""} />
        </div>
        <div className="form-field form-field-full">
          <label htmlFor="inv-part-equipment">Kompatibilitas Equipment Type</label>
          <select
            id="inv-part-equipment"
            name="equipmentTypeIds"
            multiple
            defaultValue={part?.equipmentTypes.map((item) => String(item.id)) ?? []}
            aria-describedby="inv-part-equipment-hint"
          >
            {equipmentTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.code} — {type.name}
              </option>
            ))}
          </select>
          <small id="inv-part-equipment-hint">Tahan Ctrl/Cmd untuk memilih lebih dari satu.</small>
        </div>
        {editing && (
          <div className="form-field">
            <label htmlFor="inv-part-active">
              <input id="inv-part-active" name="isActive" type="checkbox" defaultChecked={part?.isActive ?? true} /> Part aktif
            </label>
          </div>
        )}
      </div>
      <div className="wr-filter-actions">
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Buat Part"}
        </button>
        <button type="button" className="secondary-button" onClick={() => router.back()} disabled={busy}>
          Batal
        </button>
      </div>
    </form>
  );
}

export function DeactivatePartButton({ partId }: { partId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await apiRequest(`/api/inventory/parts/${partId}`, "DELETE");
    setBusy(false);
    if (!result.ok) setError(result.message);
    else router.refresh();
  }

  return (
    <div className="pm-inline-action">
      <button type="button" className="secondary-button" onClick={run} disabled={busy}>
        {busy ? "Memproses..." : "Nonaktifkan Part"}
      </button>
      {error && <span className="form-error" role="alert">{error}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stock in & adjustment
// ---------------------------------------------------------------------------

function PartSelect({
  id,
  parts,
  defaultValue,
}: {
  id: string;
  parts: InventoryPartOption[];
  defaultValue?: number;
}) {
  return (
    <select id={id} name="partId" required defaultValue={defaultValue ? String(defaultValue) : ""}>
      <option value="" disabled>
        Pilih part
      </option>
      {parts.map((part) => (
        <option key={part.id} value={part.id}>
          {part.code} — {part.name} ({part.unit})
        </option>
      ))}
    </select>
  );
}

function BuildingSelect({
  id,
  buildings,
  defaultValue,
}: {
  id: string;
  buildings: InventoryBuildingOption[];
  defaultValue?: number;
}) {
  return (
    <select id={id} name="buildingId" required defaultValue={defaultValue ? String(defaultValue) : ""}>
      <option value="" disabled>
        Pilih gedung
      </option>
      {buildings.map((building) => (
        <option key={building.id} value={building.id}>
          {building.code} — {building.name}
        </option>
      ))}
    </select>
  );
}

export function StockInForm({
  parts,
  buildings,
}: {
  parts: InventoryPartOption[];
  buildings: InventoryBuildingOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const qty = Number.parseInt(text(fd, "qty"), 10);
    const payload: Record<string, unknown> = {
      partId: Number.parseInt(text(fd, "partId"), 10),
      buildingId: Number.parseInt(text(fd, "buildingId"), 10),
      qty,
      reason: text(fd, "reason") || null,
      notes: text(fd, "notes") || null,
      referenceNumber: text(fd, "referenceNumber") || null,
      supplier: text(fd, "supplier") || null,
      destinationLocation: text(fd, "destinationLocation") || null,
      idempotencyKey:
        typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : null,
    };
    if (!Number.isFinite(qty) || qty < 1) {
      setError("Qty harus bilangan bulat positif.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await apiRequest("/api/inventory/movements/in", "POST", payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const data = result.data as { balanceQty?: number } | undefined;
    setMessage(`Penerimaan tercatat. Stok saat ini: ${data?.balanceQty ?? "-"}.`);
    form.reset();
    router.refresh();
  }

  if (parts.length === 0 || buildings.length === 0) {
    return (
      <p className="wo-muted">
        {parts.length === 0 ? "Belum ada part aktif." : "Anda tidak memiliki akses ke gedung mana pun."}
      </p>
    );
  }

  return (
    <details className="asset-panel pm-collapsible">
      <summary>+ Catat Penerimaan Barang (IN)</summary>
      <form className="asset-form wr-mobile-form" onSubmit={submit}>
        <FieldError message={error} />
        {message && <div className="alert alert-success" role="status">{message}</div>}
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="inv-in-part">Part *</label>
            <PartSelect id="inv-in-part" parts={parts} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-in-building">Gudang / Gedung *</label>
            <BuildingSelect id="inv-in-building" buildings={buildings} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-in-qty">Qty Masuk *</label>
            <input id="inv-in-qty" name="qty" type="number" min="1" required />
          </div>
          <div className="form-field">
            <label htmlFor="inv-in-ref">Nomor Referensi</label>
            <input id="inv-in-ref" name="referenceNumber" maxLength={120} placeholder="DO / BAST" />
          </div>
          <div className="form-field">
            <label htmlFor="inv-in-supplier">Supplier</label>
            <input id="inv-in-supplier" name="supplier" maxLength={160} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-in-loc">Lokasi Tujuan</label>
            <input id="inv-in-loc" name="destinationLocation" maxLength={120} />
          </div>
          <div className="form-field form-field-full">
            <label htmlFor="inv-in-reason">Catatan Alasan</label>
            <input id="inv-in-reason" name="reason" maxLength={500} />
          </div>
          <div className="form-field form-field-full">
            <label htmlFor="inv-in-notes">Catatan</label>
            <textarea id="inv-in-notes" name="notes" rows={2} maxLength={2000} />
          </div>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Memproses..." : "Posting Penerimaan"}
          </button>
        </div>
      </form>
    </details>
  );
}

export function AdjustmentForm({
  parts,
  buildings,
}: {
  parts: InventoryPartOption[];
  buildings: InventoryBuildingOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const adjustmentQty = Number.parseInt(text(fd, "adjustmentQty"), 10);
    if (!Number.isFinite(adjustmentQty) || adjustmentQty === 0) {
      setError("Qty penyesuaian harus bilangan bulat bukan 0.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await apiRequest("/api/inventory/movements/adjust", "POST", {
      partId: Number.parseInt(text(fd, "partId"), 10),
      buildingId: Number.parseInt(text(fd, "buildingId"), 10),
      adjustmentQty,
      reason: text(fd, "reason"),
      notes: text(fd, "notes") || null,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage("Permintaan penyesuaian dibuat dan menunggu persetujuan Chief.");
    form.reset();
    router.refresh();
  }

  if (parts.length === 0 || buildings.length === 0) {
    return (
      <p className="wo-muted">
        {parts.length === 0 ? "Belum ada part aktif." : "Anda tidak memiliki akses ke gedung mana pun."}
      </p>
    );
  }

  return (
    <details className="asset-panel pm-collapsible">
      <summary>+ Ajukan Penyesuaian Stok (ADJUST)</summary>
      <form className="asset-form wr-mobile-form" onSubmit={submit}>
        <FieldError message={error} />
        {message && <div className="alert alert-success" role="status">{message}</div>}
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="inv-adj-part">Part *</label>
            <PartSelect id="inv-adj-part" parts={parts} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-adj-building">Gedung *</label>
            <BuildingSelect id="inv-adj-building" buildings={buildings} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-adj-qty">Qty Penyesuaian * (+/-)</label>
            <input id="inv-adj-qty" name="adjustmentQty" type="number" required placeholder="-5 atau 10" />
          </div>
          <div className="form-field form-field-full">
            <label htmlFor="inv-adj-reason">Alasan * (min. 5 karakter)</label>
            <input id="inv-adj-reason" name="reason" required minLength={5} maxLength={500} />
          </div>
          <div className="form-field form-field-full">
            <label htmlFor="inv-adj-notes">Catatan</label>
            <textarea id="inv-adj-notes" name="notes" rows={2} maxLength={2000} />
          </div>
        </div>
        <div className="wr-filter-actions">
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Memproses..." : "Ajukan Penyesuaian"}
          </button>
        </div>
      </form>
    </details>
  );
}

export function DecisionButtons({
  url,
  approveLabel = "Setujui",
  rejectLabel = "Tolak",
}: {
  url: string;
  approveLabel?: string;
  rejectLabel?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");

  async function decide(decision: "APPROVED" | "REJECTED") {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await apiRequest(url, "POST", { decision, note: note.trim() || null });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setNote("");
    router.refresh();
  }

  return (
    <div className="inv-decision">
      <div className="pm-inline-action">
        <input
          aria-label="Catatan keputusan"
          placeholder="Catatan (opsional)"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={500}
        />
        <button type="button" className="primary-button" onClick={() => decide("APPROVED")} disabled={busy}>
          {approveLabel}
        </button>
        <button type="button" className="secondary-button" onClick={() => decide("REJECTED")} disabled={busy}>
          {rejectLabel}
        </button>
      </div>
      {error && <span className="form-error" role="alert">{error}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stock opname
// ---------------------------------------------------------------------------

type OpnameRow = { partId: string; countedQty: string; notes: string };

export function OpnameCreateForm({
  parts,
  buildings,
}: {
  parts: InventoryPartOption[];
  buildings: InventoryBuildingOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [buildingId, setBuildingId] = useState("");
  const [rows, setRows] = useState<OpnameRow[]>([{ partId: "", countedQty: "", notes: "" }]);

  function updateRow(index: number, patch: Partial<OpnameRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fd = new FormData(event.currentTarget);
    const items = rows
      .filter((row) => row.partId && row.countedQty !== "")
      .map((row) => ({
        partId: Number.parseInt(row.partId, 10),
        countedQty: Number.parseInt(row.countedQty, 10),
        notes: row.notes.trim() || null,
      }));
    if (!buildingId) {
      setError("Pilih gedung.");
      return;
    }
    if (items.length === 0 || items.some((item) => !Number.isFinite(item.countedQty) || item.countedQty < 0)) {
      setError("Isi minimal satu item dengan qty terhitung yang valid.");
      return;
    }
    if (new Set(items.map((item) => item.partId)).size !== items.length) {
      setError("Part duplikat dalam satu opname.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await apiRequest("/api/inventory/opname", "POST", {
      buildingId: Number.parseInt(buildingId, 10),
      notes: text(fd, "notes") || null,
      items,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setRows([{ partId: "", countedQty: "", notes: "" }]);
    setBuildingId("");
    router.refresh();
  }

  if (parts.length === 0 || buildings.length === 0) {
    return (
      <p className="wo-muted">
        {parts.length === 0 ? "Belum ada part aktif." : "Anda tidak memiliki akses ke gedung mana pun."}
      </p>
    );
  }

  return (
    <details className="asset-panel pm-collapsible">
      <summary>+ Buat Sesi Stock Opname</summary>
      <form className="asset-form wr-mobile-form" onSubmit={submit}>
        <FieldError message={error} />
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="inv-opname-building">Gedung *</label>
            <select
              id="inv-opname-building"
              required
              value={buildingId}
              onChange={(event) => setBuildingId(event.target.value)}
            >
              <option value="" disabled>
                Pilih gedung
              </option>
              {buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.code} — {building.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="inv-opname-notes">Catatan Sesi</label>
            <input id="inv-opname-notes" name="notes" maxLength={2000} />
          </div>
        </div>
        <div className="inv-opname-rows">
          {rows.map((row, index) => (
            <div className="inv-opname-row" key={index}>
              <div className="form-field">
                <label htmlFor={`inv-opname-part-${index}`}>Part #{index + 1}</label>
                <select
                  id={`inv-opname-part-${index}`}
                  value={row.partId}
                  onChange={(event) => updateRow(index, { partId: event.target.value })}
                >
                  <option value="" disabled>
                    Pilih part
                  </option>
                  {parts.map((part) => (
                    <option key={part.id} value={part.id}>
                      {part.code} — {part.name} ({part.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor={`inv-opname-qty-${index}`}>Qty Terhitung</label>
                <input
                  id={`inv-opname-qty-${index}`}
                  type="number"
                  min="0"
                  value={row.countedQty}
                  onChange={(event) => updateRow(index, { countedQty: event.target.value })}
                />
              </div>
              <div className="form-field">
                <label htmlFor={`inv-opname-note-${index}`}>Catatan Item</label>
                <input
                  id={`inv-opname-note-${index}`}
                  maxLength={500}
                  value={row.notes}
                  onChange={(event) => updateRow(index, { notes: event.target.value })}
                />
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                disabled={rows.length <= 1}
              >
                Hapus
              </button>
            </div>
          ))}
        </div>
        <div className="wr-filter-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => setRows((current) => [...current, { partId: "", countedQty: "", notes: "" }])}
          >
            + Tambah Item
          </button>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Memproses..." : "Submit Opname"}
          </button>
        </div>
      </form>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Purchase request
// ---------------------------------------------------------------------------

type PrRow = { partId: string; qty: string; unitCost: string; notes: string };

export function PurchaseRequestCreateForm({
  parts,
  buildings,
}: {
  parts: InventoryPartOption[];
  buildings: InventoryBuildingOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<PrRow[]>([{ partId: "", qty: "", unitCost: "", notes: "" }]);

  function updateRow(index: number, patch: Partial<PrRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fd = new FormData(event.currentTarget);
    const items = rows
      .filter((row) => row.partId && row.qty !== "")
      .map((row) => ({
        partId: Number.parseInt(row.partId, 10),
        qty: Number.parseInt(row.qty, 10),
        unitCost: row.unitCost.trim() || null,
        notes: row.notes.trim() || null,
      }));
    if (items.length === 0 || items.some((item) => !Number.isFinite(item.qty) || item.qty < 1)) {
      setError("Isi minimal satu item dengan qty valid.");
      return;
    }
    if (new Set(items.map((item) => item.partId)).size !== items.length) {
      setError("Part duplikat dalam satu purchase request.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await apiRequest("/api/inventory/purchase-requests", "POST", {
      buildingId: Number.parseInt(text(fd, "buildingId"), 10),
      neededBy: text(fd, "neededBy") || null,
      notes: text(fd, "notes") || null,
      items,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setRows([{ partId: "", qty: "", unitCost: "", notes: "" }]);
    router.refresh();
  }

  if (parts.length === 0 || buildings.length === 0) {
    return (
      <p className="wo-muted">
        {parts.length === 0 ? "Belum ada part aktif." : "Anda tidak memiliki akses ke gedung mana pun."}
      </p>
    );
  }

  return (
    <details className="asset-panel pm-collapsible">
      <summary>+ Buat Purchase Request</summary>
      <form className="asset-form wr-mobile-form" onSubmit={submit}>
        <FieldError message={error} />
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="inv-pr-building">Gedung *</label>
            <BuildingSelect id="inv-pr-building" buildings={buildings} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-pr-needed">Dibutuhkan Sebelum</label>
            <input id="inv-pr-needed" name="neededBy" type="date" />
          </div>
          <div className="form-field form-field-full">
            <label htmlFor="inv-pr-notes">Catatan</label>
            <input id="inv-pr-notes" name="notes" maxLength={2000} />
          </div>
        </div>
        <div className="inv-opname-rows">
          {rows.map((row, index) => (
            <div className="inv-opname-row inv-pr-row" key={index}>
              <div className="form-field">
                <label htmlFor={`inv-pr-part-${index}`}>Part #{index + 1}</label>
                <select
                  id={`inv-pr-part-${index}`}
                  value={row.partId}
                  onChange={(event) => updateRow(index, { partId: event.target.value })}
                >
                  <option value="" disabled>
                    Pilih part
                  </option>
                  {parts.map((part) => (
                    <option key={part.id} value={part.id}>
                      {part.code} — {part.name} ({part.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor={`inv-pr-qty-${index}`}>Qty</label>
                <input
                  id={`inv-pr-qty-${index}`}
                  type="number"
                  min="1"
                  value={row.qty}
                  onChange={(event) => updateRow(index, { qty: event.target.value })}
                />
              </div>
              <div className="form-field">
                <label htmlFor={`inv-pr-cost-${index}`}>Estimasi Harga Satuan</label>
                <input
                  id={`inv-pr-cost-${index}`}
                  inputMode="decimal"
                  placeholder="Opsional"
                  value={row.unitCost}
                  onChange={(event) => updateRow(index, { unitCost: event.target.value })}
                />
              </div>
              <div className="form-field">
                <label htmlFor={`inv-pr-note-${index}`}>Catatan Item</label>
                <input
                  id={`inv-pr-note-${index}`}
                  maxLength={500}
                  value={row.notes}
                  onChange={(event) => updateRow(index, { notes: event.target.value })}
                />
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                disabled={rows.length <= 1}
              >
                Hapus
              </button>
            </div>
          ))}
        </div>
        <div className="wr-filter-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() =>
              setRows((current) => [...current, { partId: "", qty: "", unitCost: "", notes: "" }])
            }
          >
            + Tambah Item
          </button>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Memproses..." : "Ajukan Purchase Request"}
          </button>
        </div>
      </form>
    </details>
  );
}
