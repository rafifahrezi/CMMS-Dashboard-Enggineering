"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import type { MasterDto } from "@/lib/master/registry";

export type ParentOption = {
  id: number;
  name: string;
  code: string | null;
  parentId?: number | null;
};

type ApiResult = {
  ok: boolean;
  error?: string;
  message?: string;
  data?: unknown;
};

const ERROR_LABELS: Record<string, string> = {
  NETWORK_ERROR: "Gagal menghubungi server.",
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  UNAUTHENTICATED: "Sesi Anda telah berakhir. Silakan login kembali.",
  NOT_FOUND: "Data tidak ditemukan atau berada di luar scope akses Anda.",
  DUPLICATE: "Kode atau nama sudah digunakan dalam scope yang sama.",
  IN_USE: "Data masih dipakai aset aktif atau record lain. Kode tidak dapat diubah.",
  CONFIRM_REQUIRED: "Data masih dipakai aset aktif. Konfirmasi diperlukan.",
  PARENT_INACTIVE: "Induk nonaktif. Aktifkan induk terlebih dahulu.",
  PARENT_NOT_FOUND: "Induk tidak ditemukan.",
  STALE: "Data sudah berubah oleh pengguna lain. Muat ulang halaman.",
  CONFLICT: "Terjadi konflik data. Coba lagi.",
};

async function api(
  url: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  try {
    const response = await fetch(url, {
      method,
      headers:
        body !== undefined ? { "Content-Type": "application/json" } : undefined,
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
    return { ok: false, error: "NETWORK_ERROR" };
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

type Usage = {
  children: number;
  activeAssets: number;
  totalAssets: number;
};

function Fields({
  entity,
  mode,
  row,
  parentOptions,
  familyOptions,
  idPrefix,
}: {
  entity: string;
  mode: "create" | "edit";
  row?: MasterDto;
  parentOptions?: ParentOption[];
  familyOptions?: string[];
  idPrefix: string;
}) {
  const needsParent = entity === "floors" || entity === "rooms";
  return (
    <>
      {mode === "create" && entity === "floors" && (
        <div className="form-field form-field-full">
          <label htmlFor={`${idPrefix}-parent`}>Gedung</label>
          <select id={`${idPrefix}-parent`} name="buildingId" required defaultValue="">
            <option value="" disabled>
              Pilih gedung
            </option>
            {(parentOptions ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.code ? `${option.code} — ` : ""}
                {option.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {mode === "create" && entity === "rooms" && (
        <div className="form-field form-field-full">
          <label htmlFor={`${idPrefix}-parent`}>Lantai</label>
          <select id={`${idPrefix}-parent`} name="floorId" required defaultValue="">
            <option value="" disabled>
              Pilih lantai
            </option>
            {(parentOptions ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.code ? `${option.code} — ` : ""}
                {option.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {needsParent && mode === "edit" && (
        <p className="form-hint">
          Induk tidak dapat dipindahkan melalui halaman ini.
        </p>
      )}
      <div className="form-field">
        <label htmlFor={`${idPrefix}-code`}>
          Kode {entity === "rooms" ? "(opsional)" : ""}
        </label>
        <input
          id={`${idPrefix}-code`}
          name="code"
          type="text"
          maxLength={64}
          required={mode === "create" && entity !== "rooms"}
          pattern="[A-Za-z0-9][A-Za-z0-9._-]*"
          defaultValue={row?.code ?? ""}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="form-field">
        <label htmlFor={`${idPrefix}-name`}>Nama</label>
        <input
          id={`${idPrefix}-name`}
          name="name"
          type="text"
          maxLength={255}
          required
          defaultValue={row?.name ?? ""}
          autoComplete="off"
        />
      </div>
      {entity === "floors" && (
        <div className="form-field">
          <label htmlFor={`${idPrefix}-order`}>Urutan</label>
          <input
            id={`${idPrefix}-order`}
            name="floorOrder"
            type="number"
            min={-9999}
            max={9999}
            defaultValue={row?.floorOrder ?? 0}
          />
        </div>
      )}
      {entity === "rooms" && (
        <div className="form-field">
          <label htmlFor={`${idPrefix}-type`}>Tipe Ruang</label>
          <input
            id={`${idPrefix}-type`}
            name="roomType"
            type="text"
            maxLength={120}
            defaultValue={row?.roomType ?? ""}
            autoComplete="off"
          />
        </div>
      )}
      {entity === "equipment-types" && (
        <div className="form-field">
          <label htmlFor={`${idPrefix}-family`}>Equipment Family</label>
          <input
            id={`${idPrefix}-family`}
            name="equipmentFamily"
            type="text"
            maxLength={120}
            list={`${idPrefix}-family-list`}
            defaultValue={row?.equipmentFamily ?? ""}
            autoComplete="off"
          />
          <datalist id={`${idPrefix}-family-list`}>
            {(familyOptions ?? []).map((family) => (
              <option key={family} value={family} />
            ))}
          </datalist>
        </div>
      )}
      {entity !== "floors" && (
        <div className="form-field form-field-full">
          <label htmlFor={`${idPrefix}-description`}>Deskripsi</label>
          <textarea
            id={`${idPrefix}-description`}
            name="description"
            rows={2}
            maxLength={2000}
            defaultValue={row?.description ?? ""}
          />
        </div>
      )}
      {mode === "edit" && (
        <>
          <input type="hidden" name="updatedAt" value={row?.updatedAt ?? ""} />
          <div className="form-field form-field-full">
            <label htmlFor={`${idPrefix}-reason`}>Alasan perubahan (opsional)</label>
            <input
              id={`${idPrefix}-reason`}
              name="reason"
              type="text"
              maxLength={300}
              autoComplete="off"
            />
          </div>
        </>
      )}
    </>
  );
}

function buildPayload(
  form: HTMLFormElement,
  entity: string,
  mode: "create" | "edit",
): Record<string, unknown> | null {
  const fd = new FormData(form);
  const payload: Record<string, unknown> = {};
  const code = String(fd.get("code") ?? "").trim();
  if (entity === "rooms") {
    payload.code = code ? code : null;
  } else if (mode === "create" || code) {
    payload.code = code;
  }
  const name = String(fd.get("name") ?? "").trim();
  if (mode === "create" || name) payload.name = name;

  const description = String(fd.get("description") ?? "").trim();
  if (entity !== "floors") {
    payload.description = description ? description : null;
  }
  if (mode === "create") {
    if (entity === "floors") {
      const raw = Number.parseInt(String(fd.get("buildingId") ?? ""), 10);
      if (!Number.isInteger(raw)) return null;
      payload.buildingId = raw;
      const order = Number.parseInt(String(fd.get("floorOrder") ?? "0"), 10);
      if (Number.isInteger(order)) payload.floorOrder = order;
    }
    if (entity === "rooms") {
      const raw = Number.parseInt(String(fd.get("floorId") ?? ""), 10);
      if (!Number.isInteger(raw)) return null;
      payload.floorId = raw;
      const roomType = String(fd.get("roomType") ?? "").trim();
      payload.roomType = roomType ? roomType : null;
    }
    if (entity === "equipment-types") {
      const family = String(fd.get("equipmentFamily") ?? "").trim();
      payload.equipmentFamily = family ? family : null;
    }
    return payload;
  }

  const updatedAt = String(fd.get("updatedAt") ?? "");
  if (!updatedAt) return null;
  payload.updatedAt = updatedAt;
  const reason = String(fd.get("reason") ?? "").trim();
  if (reason) payload.reason = reason;
  if (entity === "floors") {
    const rawOrder = fd.get("floorOrder");
    if (rawOrder !== null) {
      const order = Number.parseInt(String(rawOrder), 10);
      if (Number.isInteger(order)) payload.floorOrder = order;
    }
  }
  if (entity === "rooms") {
    const roomType = String(fd.get("roomType") ?? "").trim();
    payload.roomType = roomType ? roomType : null;
  }
  if (entity === "equipment-types") {
    const family = String(fd.get("equipmentFamily") ?? "").trim();
    payload.equipmentFamily = family ? family : null;
  }
  return payload;
}

export function MasterCreateForm({
  entity,
  label,
  parentOptions,
  familyOptions,
}: {
  entity: string;
  label: string;
  parentOptions?: ParentOption[];
  familyOptions?: string[];
}) {
  const router = useRouter();
  const idPrefix = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (busy) return;
    const payload = buildPayload(form, entity, "create");
    if (!payload) {
      setError(ERROR_LABELS.INVALID_INPUT);
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await api(`/api/master/${entity}`, "POST", payload);
    setBusy(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    form.reset();
    setSuccess(`${label} berhasil ditambahkan.`);
    router.refresh();
  }

  return (
    <details className="detail-card master-create">
      <summary className="master-create-summary">+ Tambah {label}</summary>
      <form className="form-grid" onSubmit={submit} noValidate>
        {error && (
          <div className="alert alert-error form-field-full" role="alert">
            {error}
          </div>
        )}
        {success && (
          <div className="alert alert-success form-field-full" role="status">
            {success}
          </div>
        )}
        <Fields
          entity={entity}
          mode="create"
          parentOptions={parentOptions}
          familyOptions={familyOptions}
          idPrefix={idPrefix}
        />
        <div className="form-actions form-field-full">
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Menyimpan..." : `Simpan ${label}`}
          </button>
        </div>
      </form>
    </details>
  );
}

function UsageSummary({ usage }: { usage: Usage }) {
  return (
    <ul className="master-usage-list">
      <li>Anak / turunan: {usage.children}</li>
      <li>Aset aktif: {usage.activeAssets}</li>
      <li>Total aset (termasuk nonaktif): {usage.totalAssets}</li>
    </ul>
  );
}

export function MasterRowActions({
  entity,
  row,
  label,
  canUpdate,
  canDeactivate,
  parentOptions,
  familyOptions,
}: {
  entity: string;
  row: MasterDto;
  label: string;
  canUpdate: boolean;
  canDeactivate: boolean;
  parentOptions?: ParentOption[];
  familyOptions?: string[];
}) {
  const router = useRouter();
  const idPrefix = useId();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusDialog, setStatusDialog] = useState<{
    usage: Usage;
    target: boolean;
  } | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  async function submitEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const payload = buildPayload(event.currentTarget, entity, "edit");
    if (!payload) {
      setError(ERROR_LABELS.INVALID_INPUT);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await api(`/api/master/${entity}/${row.id}`, "PATCH", payload);
    setBusy(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    setEditing(false);
    router.refresh();
  }

  async function openStatusDialog() {
    if (busy) return;
    setBusy(true);
    setStatusError(null);
    const result = await api(`/api/master/${entity}/${row.id}`, "GET");
    setBusy(false);
    if (!result.ok) {
      setError(errorText(result));
      return;
    }
    const data = result.data as { data?: { usage?: Usage } } | undefined;
    const usage = data?.data?.usage;
    if (!usage) {
      setError("Gagal memuat informasi penggunaan.");
      return;
    }
    setStatusDialog({ usage, target: !row.isActive });
  }

  async function confirmStatus(confirm: boolean) {
    if (!statusDialog || busy) return;
    setBusy(true);
    setStatusError(null);
    const result = await api(
      `/api/master/${entity}/${row.id}/status`,
      "PATCH",
      { isActive: statusDialog.target, confirm },
    );
    setBusy(false);
    if (!result.ok) {
      setStatusError(errorText(result));
      return;
    }
    setStatusDialog(null);
    router.refresh();
  }

  const isCatalog =
    entity === "asset-categories" ||
    entity === "equipment-types" ||
    entity === "divisions";
  const blockedByActiveAssets =
    statusDialog !== null &&
    !statusDialog.target &&
    !isCatalog &&
    statusDialog.usage.activeAssets > 0;

  return (
    <div className="master-row-actions">
      {canUpdate && (
        <button
          type="button"
          className="table-action"
          onClick={() => {
            setEditing((value) => !value);
            setError(null);
          }}
          aria-expanded={editing}
        >
          {editing ? "Tutup" : "Ubah"}
        </button>
      )}
      {canDeactivate && (
        <button
          type="button"
          className="table-action"
          onClick={openStatusDialog}
          disabled={busy}
        >
          {row.isActive ? "Nonaktifkan" : "Aktifkan"}
        </button>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {editing && (
        <form className="form-grid master-edit-form" onSubmit={submitEdit} noValidate>
          <Fields
            entity={entity}
            mode="edit"
            row={row}
            parentOptions={parentOptions}
            familyOptions={familyOptions}
            idPrefix={idPrefix}
          />
          <div className="form-actions form-field-full">
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? "Menyimpan..." : "Simpan perubahan"}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setEditing(false)}
              disabled={busy}
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {statusDialog && (
        <div
          className="modal-backdrop"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === "Escape") setStatusDialog(null);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${idPrefix}-status-title`}
          >
            <h2 id={`${idPrefix}-status-title`}>
              {statusDialog.target ? "Aktifkan" : "Nonaktifkan"} {label}
            </h2>
            <p>
              {row.code ? `${row.code} — ` : ""}
              {row.name}
            </p>
            <UsageSummary usage={statusDialog.usage} />
            {blockedByActiveAssets ? (
              <div className="alert alert-error" role="alert">
                Masih ada aset aktif di bawah lokasi ini. Nonaktifkan atau
                pindahkan aset terlebih dahulu.
              </div>
            ) : (
              <p>
                {statusDialog.target
                  ? "Data akan kembali tersedia untuk transaksi baru."
                  : isCatalog && statusDialog.usage.activeAssets > 0
                    ? "Data masih dipakai aset aktif. Aset lama tidak berubah, tetapi item ini hilang dari dropdown transaksi baru."
                    : "Data tidak akan muncul di dropdown transaksi baru. Histori tetap tersimpan."}
              </p>
            )}
            {statusError && (
              <div className="alert alert-error" role="alert">
                {statusError}
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setStatusDialog(null)}
                disabled={busy}
                autoFocus
              >
                Batal
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy || blockedByActiveAssets}
                onClick={() =>
                  confirmStatus(
                    isCatalog &&
                      !statusDialog.target &&
                      statusDialog.usage.activeAssets > 0,
                  )
                }
              >
                {busy
                  ? "Memproses..."
                  : statusDialog.target
                    ? "Aktifkan"
                    : "Nonaktifkan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
