"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AssetDetailDto } from "@/lib/assets/service";
import {
  assetFiltersToSearchParams,
  type AssetListFilters,
} from "@/lib/assets/schemas";

export type LookupOption = {
  id: number;
  code: string | null;
  name: string;
  parentId?: number | null;
};

type ApiErrorBody = {
  error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
  message?: string;
};

const ERROR_LABELS: Record<string, string> = {
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  INVALID_LOCATION: "Lokasi tidak valid. Periksa gedung, lantai, dan ruang.",
  MASTER_INACTIVE: "Master data yang dipilih sudah nonaktif.",
  DUPLICATE_CODE: "Kode aset sudah digunakan.",
  READ_ONLY: "Aset retired tidak dapat diubah.",
  STALE: "Data sudah diubah orang lain, muat ulang halaman.",
  INVALID_TRANSITION: "Transisi status tidak diizinkan.",
  RETIRE_REQUEST_EXISTS: "Usulan pensiun sudah ada untuk aset ini.",
  NO_RETIRE_REQUEST: "Tidak ada usulan pensiun untuk aset ini.",
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  NOT_FOUND: "Data tidak ditemukan atau berada di luar scope akses Anda.",
  UNAUTHENTICATED: "Sesi Anda telah berakhir. Silakan login kembali.",
  EXPORT_LIMIT: "Hasil export lebih dari 10.000 baris. Persempit filter.",
  NETWORK_ERROR: "Gagal menghubungi server.",
};

function parseApiError(status: number, body: unknown): { code: string; message: string } {
  const value =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as ApiErrorBody)
      : {};
  if (value.error && typeof value.error === "object") {
    const code = value.error.code ?? "ERROR";
    const detailsMessage =
      value.error.details && typeof value.error.details.issue === "string"
        ? value.error.details.issue
        : null;
    return {
      code,
      message:
        value.error.message ??
        detailsMessage ??
        ERROR_LABELS[code] ??
        "Terjadi kesalahan.",
    };
  }
  if (typeof value.error === "string") {
    return {
      code: value.error,
      message:
        value.message ?? ERROR_LABELS[value.error] ?? "Terjadi kesalahan.",
    };
  }
  if (value.message) return { code: "ERROR", message: value.message };
  if (status === 401) {
    return { code: "UNAUTHENTICATED", message: ERROR_LABELS.UNAUTHENTICATED };
  }
  if (status === 403) {
    return { code: "FORBIDDEN", message: ERROR_LABELS.FORBIDDEN };
  }
  return { code: "ERROR", message: "Terjadi kesalahan. Silakan coba lagi." };
}

async function apiRequest(
  url: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; code: string; message: string }
> {
  try {
    const response = await fetch(url, {
      method,
      headers:
        body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = parseApiError(response.status, json);
      return { ok: false, ...parsed };
    }
    const data =
      json && typeof json === "object" && !Array.isArray(json)
        ? (json as { data?: unknown }).data
        : undefined;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      code: "NETWORK_ERROR",
      message: ERROR_LABELS.NETWORK_ERROR,
    };
  }
}

function optionLabel(option: LookupOption): string {
  return option.code ? `${option.code} - ${option.name}` : option.name;
}

async function fetchLookup(
  entity: "floors" | "rooms",
  parentId: string,
): Promise<LookupOption[]> {
  if (!parentId) return [];
  const response = await fetch(
    `/api/lookups/${entity}?parentId=${encodeURIComponent(parentId)}`,
    { cache: "no-store" },
  );
  if (!response.ok) return [];
  const json: unknown = await response.json().catch(() => null);
  if (
    json &&
    typeof json === "object" &&
    "data" in json &&
    Array.isArray((json as { data?: unknown }).data)
  ) {
    return (json as { data: LookupOption[] }).data;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Filter bar
// ---------------------------------------------------------------------------

function filtersFromSearch(filters: AssetListFilters): AssetListFilters {
  return { ...filters };
}

export function AssetFilterBar({
  initial,
  buildings,
  categories,
  equipmentTypes,
  initialFloors,
  initialRooms,
}: {
  initial: AssetListFilters;
  buildings: LookupOption[];
  categories: LookupOption[];
  equipmentTypes: LookupOption[];
  initialFloors: LookupOption[];
  initialRooms: LookupOption[];
}) {
  const router = useRouter();
  const [filters, setFilters] = useState<AssetListFilters>(() =>
    filtersFromSearch(initial),
  );
  const filtersRef = useRef(filters);
  const [floors, setFloors] = useState<LookupOption[]>(initialFloors);
  const [rooms, setRooms] = useState<LookupOption[]>(initialRooms);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function navigate(next: AssetListFilters) {
    const params = assetFiltersToSearchParams({ ...next, page: 1 });
    params.delete("page");
    const query = params.toString();
    router.push(query ? `/assets?${query}` : "/assets");
  }

  function apply(next: AssetListFilters) {
    setFilters(next);
    filtersRef.current = next;
    navigate(next);
  }

  function handleSearch(value: string) {
    const next = { ...filtersRef.current, q: value, page: 1 };
    setFilters(next);
    filtersRef.current = next;
    if (timerRef.current) clearTimeout(timerRef.current);
    const trimmed = value.trim();
    if (trimmed.length === 1) return;
    timerRef.current = setTimeout(() => {
      const latest = filtersRef.current;
      const q = latest.q?.trim() ?? "";
      navigate({
        ...latest,
        q: q.length >= 2 ? q : undefined,
        page: 1,
      });
    }, 350);
  }

  async function handleBuildingChange(value: string) {
    const next: AssetListFilters = {
      ...filtersRef.current,
      buildingId: value ? Number(value) : undefined,
      floorId: undefined,
      roomId: undefined,
      page: 1,
    };
    setFloors([]);
    setRooms([]);
    apply(next);
    if (value) {
      const options = await fetchLookup("floors", value);
      setFloors(options);
    }
  }

  async function handleFloorChange(value: string) {
    const next: AssetListFilters = {
      ...filtersRef.current,
      floorId: value ? Number(value) : undefined,
      roomId: undefined,
      page: 1,
    };
    setRooms([]);
    apply(next);
    if (value) {
      const options = await fetchLookup("rooms", value);
      setRooms(options);
    }
  }

  return (
    <form
      className="asset-filters asset-filters-modern"
      role="search"
      aria-label="Filter aset"
      onSubmit={(event) => {
        event.preventDefault();
        if (timerRef.current) clearTimeout(timerRef.current);
        apply({
          ...filtersRef.current,
          q:
            (filtersRef.current.q?.trim().length ?? 0) >= 2
              ? filtersRef.current.q?.trim()
              : undefined,
          page: 1,
        });
      }}
    >
      <div className="filter-field filter-search">
        <label htmlFor="asset-q">Cari aset</label>
        <input
          id="asset-q"
          className="asset-search"
          name="q"
          type="search"
          value={filters.q ?? ""}
          onChange={(event) => handleSearch(event.target.value)}
          placeholder="Kode, nama, atau no. aset (min. 2 karakter)"
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div className="filter-field">
        <label htmlFor="asset-building">Gedung</label>
        <select
          id="asset-building"
          name="buildingId"
          value={filters.buildingId ? String(filters.buildingId) : ""}
          onChange={(event) => void handleBuildingChange(event.target.value)}
        >
          <option value="">Semua gedung</option>
          {buildings.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-floor">Lantai</label>
        <select
          id="asset-floor"
          name="floorId"
          value={filters.floorId ? String(filters.floorId) : ""}
          disabled={!filters.buildingId}
          onChange={(event) => void handleFloorChange(event.target.value)}
        >
          <option value="">Semua lantai</option>
          {floors.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-room">Ruang</label>
        <select
          id="asset-room"
          name="roomId"
          value={filters.roomId ? String(filters.roomId) : ""}
          disabled={!filters.floorId}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              roomId: event.target.value ? Number(event.target.value) : undefined,
              page: 1,
            })
          }
        >
          <option value="">Semua ruang</option>
          {rooms.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-category">Kategori</label>
        <select
          id="asset-category"
          name="categoryId"
          value={filters.categoryId ? String(filters.categoryId) : ""}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              categoryId: event.target.value ? Number(event.target.value) : undefined,
              page: 1,
            })
          }
        >
          <option value="">Semua kategori</option>
          {categories.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-type">Tipe equipment</label>
        <select
          id="asset-type"
          name="typeId"
          value={filters.typeId ? String(filters.typeId) : ""}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              typeId: event.target.value ? Number(event.target.value) : undefined,
              page: 1,
            })
          }
        >
          <option value="">Semua tipe</option>
          {equipmentTypes.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-status">Status</label>
        <select
          id="asset-status"
          name="status"
          value={filters.status ?? ""}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              status: (event.target.value || undefined) as AssetListFilters["status"],
              page: 1,
            })
          }
        >
          <option value="">Semua status</option>
          <option value="ACTIVE">Active</option>
          <option value="OUT_OF_SERVICE">Out of Service</option>
          <option value="RETIRED">Retired</option>
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-sort">Urutkan</label>
        <select
          id="asset-sort"
          name="sort"
          value={filters.sort}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              sort: event.target.value as AssetListFilters["sort"],
              page: 1,
            })
          }
        >
          <option value="assetCode">Kode aset</option>
          <option value="assetName">Nama aset</option>
          <option value="noAsset">No. aset</option>
          <option value="installationDate">Tanggal instalasi</option>
          <option value="status">Status</option>
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-order">Arah</label>
        <select
          id="asset-order"
          name="order"
          value={filters.order}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              order: event.target.value as "asc" | "desc",
              page: 1,
            })
          }
        >
          <option value="asc">Naik</option>
          <option value="desc">Turun</option>
        </select>
      </div>

      <div className="filter-field">
        <label htmlFor="asset-page-size">Per halaman</label>
        <select
          id="asset-page-size"
          name="pageSize"
          value={String(filters.pageSize)}
          onChange={(event) =>
            apply({
              ...filtersRef.current,
              pageSize: Number(event.target.value),
              page: 1,
            })
          }
        >
          {[10, 20, 25, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-field checkbox-field">
        <label htmlFor="asset-pending-retire">
          <input
            id="asset-pending-retire"
            type="checkbox"
            checked={filters.pendingRetire === true}
            onChange={(event) =>
              apply({
                ...filtersRef.current,
                pendingRetire: event.target.checked ? true : undefined,
                page: 1,
              })
            }
          />{" "}
          Hanya usulan pensiun
        </label>
      </div>

      <div className="filter-actions">
        <button type="submit" className="primary-button">
          Terapkan
        </button>
        <Link href="/assets" className="secondary-button">
          Reset
        </Link>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Create / edit form
// ---------------------------------------------------------------------------

type AssetFormProps = {
  mode: "create" | "edit";
  asset?: AssetDetailDto;
  buildings: LookupOption[];
  floors: LookupOption[];
  rooms: LookupOption[];
  categories: LookupOption[];
  equipmentTypes: LookupOption[];
  divisions: LookupOption[];
  canRelocateBuilding: boolean;
};

export function AssetForm({
  mode,
  asset,
  buildings,
  floors: initialFloors,
  rooms: initialRooms,
  categories,
  equipmentTypes,
  divisions,
  canRelocateBuilding,
}: AssetFormProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [floors, setFloors] = useState<LookupOption[]>(initialFloors);
  const [rooms, setRooms] = useState<LookupOption[]>(initialRooms);
  const [buildingId, setBuildingId] = useState(
    asset?.buildingId ? String(asset.buildingId) : "",
  );
  const [floorId, setFloorId] = useState(
    asset?.floorId ? String(asset.floorId) : "",
  );
  const [roomId, setRoomId] = useState(
    asset?.roomId ? String(asset.roomId) : "",
  );
  const today = new Date().toISOString().slice(0, 10);

  async function changeBuilding(value: string) {
    setBuildingId(value);
    setFloorId("");
    setRoomId("");
    setFloors([]);
    setRooms([]);
    if (value) {
      setFloors(await fetchLookup("floors", value));
    }
  }

  async function changeFloor(value: string) {
    setFloorId(value);
    setRoomId("");
    setRooms([]);
    if (value) {
      setRooms(await fetchLookup("rooms", value));
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const nullable = (name: string) => {
      const value = text(name);
      return value.length > 0 ? value : null;
    };
    const numberValue = (name: string) => {
      const parsed = Number.parseInt(String(fd.get(name) ?? ""), 10);
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    };
    if (!buildingId || !floorId) {
      setError("Gedung dan lantai wajib dipilih.");
      return;
    }
    const payload: Record<string, unknown> = {
      assetName: text("assetName"),
      noAsset: nullable("noAsset"),
      equipmentTypeId: numberValue("equipmentTypeId"),
      categoryId: numberValue("categoryId"),
      divisionId: numberValue("divisionId"),
      buildingId: Number(buildingId),
      floorId: Number(floorId),
      roomId: roomId ? Number(roomId) : null,
      description: nullable("description"),
      manufacturer: nullable("manufacturer"),
      model: nullable("model"),
      serialNumber: nullable("serialNumber"),
      installationDate: nullable("installationDate"),
    };
    if (mode === "create") {
      payload.assetCode = text("assetCode");
    } else if (asset) {
      payload.updatedAt = asset.updatedAt;
    }

    setBusy(true);
    setError(null);
    const url =
      mode === "create"
        ? "/api/assets"
        : `/api/assets/${encodeURIComponent(asset?.assetCode ?? "")}`;
    const result = await apiRequest(
      url,
      mode === "create" ? "POST" : "PATCH",
      payload,
    );
    setBusy(false);
    if (!result.ok) {
      setError(
        result.code === "STALE"
          ? "Data sudah diubah orang lain, muat ulang halaman."
          : result.message,
      );
      return;
    }
    const saved = result.data as { assetCode?: string } | undefined;
    const savedCode = saved?.assetCode ?? text("assetCode");
    router.push(`/assets/${encodeURIComponent(savedCode)}`);
    router.refresh();
  }

  return (
    <form className="asset-panel form-grid asset-form" onSubmit={submit} noValidate>
      {error && (
        <div className="alert alert-error form-field-full" role="alert">
          {error}
        </div>
      )}

      <div className="form-field">
        <label htmlFor="asset-code">Kode Aset</label>
        <input
          id="asset-code"
          name="assetCode"
          type="text"
          maxLength={50}
          required
          readOnly={mode === "edit"}
          disabled={mode === "edit"}
          defaultValue={asset?.assetCode ?? ""}
          pattern="[A-Za-z0-9][A-Za-z0-9._-]*"
          autoComplete="off"
          spellCheck={false}
        />
        <small>
          {mode === "edit"
            ? "Kode aset tidak dapat diubah."
            : "Huruf, angka, titik, garis bawah, atau strip. Maksimum 50 karakter."}
        </small>
      </div>

      <div className="form-field">
        <label htmlFor="asset-name">Nama Aset</label>
        <input
          id="asset-name"
          name="assetName"
          type="text"
          maxLength={200}
          required
          defaultValue={asset?.assetName ?? ""}
          autoComplete="off"
        />
      </div>

      <div className="form-field">
        <label htmlFor="asset-no">No. Aset</label>
        <input
          id="asset-no"
          name="noAsset"
          type="text"
          maxLength={100}
          defaultValue={asset?.noAsset ?? ""}
          autoComplete="off"
        />
      </div>

      <div className="form-field">
        <label htmlFor="asset-installation">Tanggal Instalasi</label>
        <input
          id="asset-installation"
          name="installationDate"
          type="date"
          max={today}
          defaultValue={asset?.installationDate?.slice(0, 10) ?? ""}
        />
      </div>

      <div className="form-field">
        <label htmlFor="asset-category">Kategori</label>
        <select
          id="asset-category"
          name="categoryId"
          required
          defaultValue={asset?.categoryId ? String(asset.categoryId) : ""}
        >
          <option value="" disabled>
            Pilih kategori
          </option>
          {categories.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="asset-type">Tipe Equipment</label>
        <select
          id="asset-type"
          name="equipmentTypeId"
          required
          defaultValue={
            asset?.equipmentTypeId ? String(asset.equipmentTypeId) : ""
          }
        >
          <option value="" disabled>
            Pilih tipe equipment
          </option>
          {equipmentTypes.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="asset-division">Divisi</label>
        <select
          id="asset-division"
          name="divisionId"
          required
          defaultValue={asset?.divisionId ? String(asset.divisionId) : ""}
        >
          <option value="" disabled>
            Pilih divisi
          </option>
          {divisions.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field form-field-full">
        <h3 className="form-section-title">Lokasi</h3>
      </div>

      <div className="form-field">
        <label htmlFor="asset-building">Gedung</label>
        <select
          id="asset-building"
          name="buildingId"
          required
          value={buildingId}
          disabled={mode === "edit" && !canRelocateBuilding}
          onChange={(event) => void changeBuilding(event.target.value)}
        >
          <option value="" disabled>
            Pilih gedung
          </option>
          {buildings.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
        {mode === "edit" && !canRelocateBuilding && (
          <small>Pindah gedung hanya dapat dilakukan Admin atau Chief.</small>
        )}
      </div>

      <div className="form-field">
        <label htmlFor="asset-floor">Lantai</label>
        <select
          id="asset-floor"
          name="floorId"
          required
          value={floorId}
          disabled={!buildingId}
          onChange={(event) => void changeFloor(event.target.value)}
        >
          <option value="" disabled>
            Pilih lantai
          </option>
          {floors.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="asset-room">Ruang (opsional)</label>
        <select
          id="asset-room"
          name="roomId"
          value={roomId}
          disabled={!floorId}
          onChange={(event) => setRoomId(event.target.value)}
        >
          <option value="">Tanpa ruang</option>
          {rooms.map((option) => (
            <option key={option.id} value={option.id}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor="asset-manufacturer">Manufacturer</label>
        <input
          id="asset-manufacturer"
          name="manufacturer"
          type="text"
          maxLength={100}
          defaultValue={asset?.manufacturer ?? ""}
          autoComplete="off"
        />
      </div>

      <div className="form-field">
        <label htmlFor="asset-model">Model</label>
        <input
          id="asset-model"
          name="model"
          type="text"
          maxLength={100}
          defaultValue={asset?.model ?? ""}
          autoComplete="off"
        />
      </div>

      <div className="form-field">
        <label htmlFor="asset-serial">Serial Number</label>
        <input
          id="asset-serial"
          name="serialNumber"
          type="text"
          maxLength={100}
          defaultValue={asset?.serialNumber ?? ""}
          autoComplete="off"
        />
      </div>

      <div className="form-field form-field-full">
        <label htmlFor="asset-description">Deskripsi</label>
        <textarea
          id="asset-description"
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={asset?.description ?? ""}
        />
      </div>

      <div className="form-actions form-field-full">
        <button type="submit" className="primary-button" disabled={busy}>
          {busy
            ? "Menyimpan..."
            : mode === "create"
              ? "Simpan Aset"
              : "Simpan Perubahan"}
        </button>
        <Link
          href={
            mode === "edit" && asset
              ? `/assets/${encodeURIComponent(asset.assetCode)}`
              : "/assets"
          }
          className="secondary-button"
        >
          Batal
        </Link>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Detail actions
// ---------------------------------------------------------------------------

type ModalKind =
  | { type: "status"; to: "ACTIVE" | "OUT_OF_SERVICE" | "RETIRED" }
  | { type: "requestRetire" }
  | { type: "rejectRetire" }
  | { type: "cancelRetire" }
  | null;

export function AssetDetailActions({
  asset,
  canOos,
  canRetire,
  canRetireRequest,
  currentUserId,
}: {
  asset: AssetDetailDto;
  canOos: boolean;
  canRetire: boolean;
  canRetireRequest: boolean;
  currentUserId: number;
}) {
  const router = useRouter();
  const [modal, setModal] = useState<ModalKind>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = Boolean(asset.retireRequestedAt);
  const isRequester = asset.retireRequestedById === currentUserId;
  const base = `/api/assets/${encodeURIComponent(asset.assetCode)}`;

  function openModal(next: ModalKind) {
    setModal(next);
    setReason("");
    setError(null);
  }

  async function submitModal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || busy) return;
    const trimmed = reason.trim();
    if (modal.type !== "cancelRetire" && trimmed.length < 5) {
      setError("Alasan wajib diisi minimal 5 karakter.");
      return;
    }
    setBusy(true);
    setError(null);
    let result:
      | { ok: true; data: unknown }
      | { ok: false; code: string; message: string };
    if (modal.type === "status") {
      result = await apiRequest(`${base}/status`, "PATCH", {
        to: modal.to,
        reason: trimmed,
      });
    } else if (modal.type === "requestRetire") {
      result = await apiRequest(`${base}/retire-request`, "POST", {
        reason: trimmed,
      });
    } else if (modal.type === "rejectRetire") {
      result = await apiRequest(`${base}/retire-request`, "DELETE", {
        reason: trimmed,
      });
    } else {
      result = await apiRequest(
        `${base}/retire-request`,
        "DELETE",
        trimmed ? { reason: trimmed } : {},
      );
    }
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setModal(null);
    setReason("");
    router.refresh();
  }

  const modalTitle =
    modal?.type === "status"
      ? modal.to === "RETIRED"
        ? "Pensiunkan Aset"
        : modal.to === "OUT_OF_SERVICE"
          ? "Set Out of Service"
          : "Aktifkan Aset"
      : modal?.type === "requestRetire"
        ? "Usulkan Pensiun"
        : modal?.type === "rejectRetire"
          ? "Tolak Usulan Pensiun"
          : modal?.type === "cancelRetire"
            ? "Batalkan Usulan Pensiun"
            : "";

  const retireRequestedLabel = asset.retireRequestedBy?.name ?? "Pengguna";
  const requestedAt = asset.retireRequestedAt
    ? new Date(asset.retireRequestedAt).toLocaleString("id-ID")
    : "";

  return (
    <div className="asset-detail-actions">
      {asset.status !== "RETIRED" && (
        <div className="detail-actions">
          {canOos && asset.status === "ACTIVE" && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => openModal({ type: "status", to: "OUT_OF_SERVICE" })}
            >
              Set Out of Service
            </button>
          )}
          {canOos && asset.status === "OUT_OF_SERVICE" && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => openModal({ type: "status", to: "ACTIVE" })}
            >
              Aktifkan
            </button>
          )}
          {canRetireRequest && !pending && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => openModal({ type: "requestRetire" })}
            >
              Usulkan Pensiun
            </button>
          )}
          {canRetire && (
            <button
              type="button"
              className="danger-button"
              onClick={() => openModal({ type: "status", to: "RETIRED" })}
            >
              Pensiunkan
            </button>
          )}
        </div>
      )}

      {pending && asset.status !== "RETIRED" && (
        <div className="asset-banner" role="status">
          <div>
            <strong>Usulan pensiun menunggu keputusan</strong>
            <p>
              Diajukan oleh {retireRequestedLabel} pada {requestedAt}.
              {asset.retireRequestReason
                ? ` Alasan: ${asset.retireRequestReason}`
                : ""}
            </p>
          </div>
          <div className="detail-actions">
            {canRetire && (
              <>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() =>
                    openModal({ type: "status", to: "RETIRED" })
                  }
                >
                  Setujui Pensiun
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => openModal({ type: "rejectRetire" })}
                >
                  Tolak Usulan
                </button>
              </>
            )}
            {isRequester && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => openModal({ type: "cancelRetire" })}
              >
                Batalkan Usulan
              </button>
            )}
          </div>
        </div>
      )}

      {modal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) setModal(null);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="asset-modal-title"
          >
            <h2 id="asset-modal-title">{modalTitle}</h2>
            <p>
              {asset.assetCode} - {asset.assetName}
            </p>
            <form onSubmit={submitModal}>
              <div className="form-field">
                <label htmlFor="asset-reason">
                  Alasan{" "}
                  {modal.type === "cancelRetire" ? "(opsional)" : "(wajib)"}
                </label>
                <textarea
                  id="asset-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  minLength={modal.type === "cancelRetire" ? undefined : 5}
                  required={modal.type !== "cancelRetire"}
                  rows={3}
                  autoFocus
                />
              </div>
              {error && (
                <div className="alert alert-error" role="alert">
                  {error}
                </div>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setModal(null)}
                  disabled={busy}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={busy}
                >
                  {busy ? "Memproses..." : "Konfirmasi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function PrintButton() {
  return (
    <button
      type="button"
      className="primary-button no-print"
      onClick={() => window.print()}
    >
      Cetak Label
    </button>
  );
}
