"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { WrDetailDto } from "@/lib/work-requests/service";
import type { LookupOption } from "@/app/assets/asset-client";
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  PRIORITY_LABELS,
  STATUS_LABELS,
  WR_PRIORITIES,
  type WrPriority,
} from "@/lib/work-requests/rules";

const PRIORITY_OPTIONS: { value: WrPriority; label: string; dot: string }[] = [
  { value: "LOW", label: PRIORITY_LABELS.LOW, dot: "#64748B" },
  { value: "MEDIUM", label: PRIORITY_LABELS.MEDIUM, dot: "#0284C7" },
  { value: "HIGH", label: PRIORITY_LABELS.HIGH, dot: "#D97706" },
  { value: "CRITICAL", label: PRIORITY_LABELS.CRITICAL, dot: "#DC2626" },
];

const ERROR_LABELS: Record<string, string> = {
  INVALID_INPUT: "Input tidak valid. Periksa kembali isian form.",
  INVALID_LOCATION: "Lokasi tidak valid. Periksa gedung, lantai, dan ruang.",
  ASSET_NOT_SELECTABLE: "Aset tidak dapat dipilih.",
  ASSET_BUILDING_MISMATCH: "Aset harus berada di gedung yang sama dengan Work Request.",
  FORBIDDEN: "Anda tidak memiliki izin untuk tindakan ini.",
  NOT_FOUND: "Data tidak ditemukan atau berada di luar scope akses Anda.",
  STALE: "Permintaan telah berubah. Muat ulang sebelum melanjutkan.",
  LOCKED: "Work Request sudah terkunci.",
  INVALID_TRANSITION: "Transisi status tidak diizinkan.",
  SELF_APPROVAL: "Pembuat tidak dapat menyetujui Work Request sendiri.",
  ATTACHMENT_LIMIT: "Maksimum 5 lampiran per Work Request.",
  FILE_TOO_LARGE: "Ukuran file maksimum 5 MB.",
  UNSUPPORTED_FILE_TYPE: "File harus berupa JPEG, PNG, atau WEBP.",
  NETWORK_ERROR: "Gagal menghubungi server.",
};

type ApiErrorBody = {
  error?: string | { code?: string; message?: string; details?: Record<string, unknown> };
  message?: string;
};

function parseApiError(status: number, body: unknown): { code: string; message: string } {
  const value = body && typeof body === "object" && !Array.isArray(body) ? (body as ApiErrorBody) : {};
  if (value.error && typeof value.error === "object") {
    const code = value.error.code ?? "ERROR";
    return { code, message: value.error.message ?? ERROR_LABELS[code] ?? "Terjadi kesalahan." };
  }
  if (typeof value.error === "string") {
    return { code: value.error, message: value.message ?? ERROR_LABELS[value.error] ?? "Terjadi kesalahan." };
  }
  if (value.message) return { code: "ERROR", message: value.message };
  if (status === 401) return { code: "UNAUTHENTICATED", message: "Sesi Anda telah berakhir. Silakan login kembali." };
  if (status === 403) return { code: "FORBIDDEN", message: ERROR_LABELS.FORBIDDEN };
  return { code: "ERROR", message: "Terjadi kesalahan. Silakan coba lagi." };
}

async function apiRequest(
  url: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<{ ok: true; data: unknown } | { ok: false; code: string; message: string }> {
  try {
    const response = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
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
    return { ok: false, code: "NETWORK_ERROR", message: ERROR_LABELS.NETWORK_ERROR };
  }
}

async function fetchLookup(entity: "floors" | "rooms", parentId: string): Promise<LookupOption[]> {
  if (!parentId) return [];
  const response = await fetch(`/api/lookups/${entity}?parentId=${encodeURIComponent(parentId)}`, {
    cache: "no-store",
  });
  if (!response.ok) return [];
  const json: unknown = await response.json().catch(() => null);
  if (json && typeof json === "object" && "data" in json && Array.isArray((json as { data: unknown }).data)) {
    return (json as { data: LookupOption[] }).data;
  }
  return [];
}

async function fetchAssetOptions(
  buildingId: number,
  floorId: number,
  q?: string,
): Promise<{ id: number; assetCode: string; assetName: string; typeName: string; roomName: string | null }[]> {
  if (!buildingId || !floorId) return [];
  const params = new URLSearchParams({ buildingId: String(buildingId), floorId: String(floorId) });
  if (q) params.set("q", q);
  const response = await fetch(`/api/work-requests/asset-options?${params}`, { cache: "no-store" });
  if (!response.ok) return [];
  const json: unknown = await response.json().catch(() => null);
  if (json && typeof json === "object" && "data" in json && Array.isArray((json as { data: unknown }).data)) {
    return (json as { data: { id: number; assetCode: string; assetName: string; typeName: string; roomName: string | null }[] }).data;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Create form
// ---------------------------------------------------------------------------

export function WrCreateForm({
  buildings,
  initialAssetCode,
}: {
  buildings: LookupOption[];
  initialAssetCode?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [floors, setFloors] = useState<LookupOption[]>([]);
  const [rooms, setRooms] = useState<LookupOption[]>([]);
  const [assets, setAssets] = useState<
    { id: number; assetCode: string; assetName: string; typeName: string; roomName: string | null }[]
  >([]);
  const [buildingId, setBuildingId] = useState("");
  const [floorId, setFloorId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [assetQuery, setAssetQuery] = useState("");
  const [assetOpen, setAssetOpen] = useState(false);
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetActiveIndex, setAssetActiveIndex] = useState(0);
  const [prefillNote, setPrefillNote] = useState<string | null>(null);
  const [prefilledAsset, setPrefilledAsset] = useState<{
    id: number;
    assetCode: string;
    assetName: string;
  } | null>(null);
  const assetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (assetTimerRef.current) clearTimeout(assetTimerRef.current);
    };
  }, []);

  // QR prefill: ?asset=KODE -> load asset and fill its location; user may change it.
  useEffect(() => {
    if (!initialAssetCode) return;
    let cancelled = false;
    void (async () => {
      setPrefillNote(`Memuat aset dari QR: ${initialAssetCode}...`);
      const response = await fetch(`/api/assets/${encodeURIComponent(initialAssetCode)}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        if (!cancelled) {
          setPrefillNote(
            `Aset QR ${initialAssetCode} tidak ditemukan. Pilih lokasi dan aset secara manual.`,
          );
        }
        return;
      }
      const json: unknown = await response.json().catch(() => null);
      const asset =
        json && typeof json === "object" && "data" in json
          ? (json as {
              data?: {
                id: number;
                assetCode: string;
                assetName: string;
                buildingId: number;
                floorId: number;
                roomId: number | null;
              };
            }).data
          : undefined;
      if (!asset || cancelled) return;
      setBuildingId(String(asset.buildingId));
      setFloorId(String(asset.floorId));
      setRoomId(asset.roomId ? String(asset.roomId) : "");
      setAssetId(String(asset.id));
      setAssetQuery(`${asset.assetCode} — ${asset.assetName}`);
      setPrefilledAsset({
        id: asset.id,
        assetCode: asset.assetCode,
        assetName: asset.assetName,
      });
      const [floorOpts, roomOpts, assetOpts] = await Promise.all([
        fetchLookup("floors", String(asset.buildingId)),
        fetchLookup("rooms", String(asset.floorId)),
        fetchAssetOptions(asset.buildingId, asset.floorId),
      ]);
      if (cancelled) return;
      setFloors(floorOpts);
      setRooms(roomOpts);
      setAssets(assetOpts);
      setPrefillNote(
        `Aset ${asset.assetCode} — ${asset.assetName} terpilih dari QR. Lokasi dapat diubah.`,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [initialAssetCode]);

  async function changeBuilding(value: string) {
    setBuildingId(value);
    setFloorId("");
    setRoomId("");
    setFloors([]);
    setRooms([]);
    setAssets([]);
    setAssetId("");
    setAssetQuery("");
    setAssetOpen(false);
    setAssetLoading(false);
    if (value) setFloors(await fetchLookup("floors", value));
  }

  async function changeFloor(value: string) {
    setFloorId(value);
    setRoomId("");
    setRooms([]);
    setAssets([]);
    setAssetId("");
    setAssetQuery("");
    setAssetOpen(false);
    if (value) {
      setAssetLoading(true);
      const [roomOpts, assetOpts] = await Promise.all([
        fetchLookup("rooms", value),
        fetchAssetOptions(Number(buildingId), Number(value)),
      ]);
      setRooms(roomOpts);
      setAssets(assetOpts);
      setAssetLoading(false);
    }
  }

  function onAssetSearch(value: string) {
    setAssetQuery(value);
    if (assetTimerRef.current) clearTimeout(assetTimerRef.current);
    if (!buildingId || !floorId) return;
    setAssetLoading(true);
    assetTimerRef.current = setTimeout(async () => {
      const opts = await fetchAssetOptions(Number(buildingId), Number(floorId), value);
      setAssets(opts);
      setAssetLoading(false);
    }, 300);
  }

  const assetChoices =
    prefilledAsset && !assets.some((a) => a.id === prefilledAsset.id)
      ? [
          {
            id: prefilledAsset.id,
            assetCode: prefilledAsset.assetCode,
            assetName: prefilledAsset.assetName,
            typeName: "",
            roomName: null,
          },
          ...assets,
        ]
      : assets;

  function selectAssetOption(asset: (typeof assetChoices)[number]) {
    setAssetId(String(asset.id));
    setAssetQuery(`${asset.assetCode} — ${asset.assetName}`);
    setAssetOpen(false);
    setAssetActiveIndex(0);
  }

  function onAssetInput(value: string) {
    setAssetQuery(value);
    setAssetOpen(true);
    setAssetActiveIndex(0);
    if (assetId) setAssetId("");
    onAssetSearch(value);
  }

  function onAssetKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setAssetOpen(true);
      if (assetChoices.length > 0) {
        setAssetActiveIndex((index) => Math.min(index + 1, assetChoices.length - 1));
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setAssetOpen(true);
      setAssetActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      const active = assetChoices[Math.min(assetActiveIndex, assetChoices.length - 1)];
      if (assetOpen && !assetLoading && active) {
        event.preventDefault();
        selectAssetOption(active);
      }
    } else if (event.key === "Escape") {
      setAssetOpen(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const files = fd
      .getAll("wr-files")
      .filter((value): value is File => value instanceof File && value.size > 0);
    const text = (name: string) => String(fd.get(name) ?? "").trim();
    const nullable = (name: string) => {
      const value = text(name);
      return value.length > 0 ? value : null;
    };
    if (!buildingId || !floorId) {
      setError("Gedung dan lantai wajib dipilih.");
      return;
    }
    const description = text("description");
    if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
      setError(`Deskripsi harus ${DESCRIPTION_MIN}–${DESCRIPTION_MAX} karakter.`);
      return;
    }
    const payload: Record<string, unknown> = {
      buildingId: Number(buildingId),
      floorId: Number(floorId),
      roomId: roomId ? Number(roomId) : null,
      assetId: assetId ? Number(assetId) : null,
      locationNote: nullable("locationNote"),
      description,
      priority: text("priority") || "MEDIUM",
    };
    setBusy(true);
    setError(null);
    const result = await apiRequest("/api/work-requests", "POST", payload);
    if (!result.ok) {
      setBusy(false);
      setError(result.message);
      return;
    }
    const saved = result.data as { id?: number } | undefined;
    if (!saved?.id) {
      setBusy(false);
      router.push("/work-request");
      router.refresh();
      return;
    }
    let failedUploads = 0;
    for (const file of files) {
      const uploadFd = new FormData();
      uploadFd.append("file", file);
      try {
        const response = await fetch(`/api/work-requests/${saved.id}/attachments`, {
          method: "POST",
          body: uploadFd,
        });
        if (!response.ok) failedUploads += 1;
      } catch {
        failedUploads += 1;
      }
    }
    setBusy(false);
    const query = failedUploads > 0 ? `?upload=${failedUploads}` : "";
    router.push(`/work-request/${saved.id}${query}`);
    router.refresh();
  }

  return (
    <form className="wo-create-form" onSubmit={submit} noValidate aria-label="Form buat Work Request" aria-busy={busy}>
      {prefillNote && (
        <div className="alert alert-info" role="status">
          {prefillNote}
        </div>
      )}
      {error && (
        <div className="wo-create-alert" role="alert">
          {error}
        </div>
      )}

      <div className="wo-field">
        <label htmlFor="wr-description">
          Deskripsi Masalah <span className="wo-req">*</span>
        </label>
        <textarea
          id="wr-description"
          name="description"
          rows={4}
          minLength={DESCRIPTION_MIN}
          maxLength={DESCRIPTION_MAX}
          required
          placeholder="Jelaskan masalah atau permintaan layanan secara detail..."
          autoComplete="off"
          disabled={busy}
        />
        <p className="wo-hint">
          {DESCRIPTION_MIN}–{DESCRIPTION_MAX} karakter. Sertakan kondisi dan dampak masalah.
        </p>
      </div>

      <fieldset id="wr-priority" className="wo-field wo-fieldset">
        <legend>Prioritas Diajukan</legend>
        <div className="wo-segment">
          {PRIORITY_OPTIONS.map((option) => (
            <label key={option.value} className="wo-segment-option">
              <input
                type="radio"
                name="priority"
                value={option.value}
                defaultChecked={option.value === "MEDIUM"}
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
        <p className="wo-hint">Prioritas dapat disesuaikan reviewer saat triage.</p>
      </fieldset>

      <div className="wo-field">
        <label htmlFor="wr-location-note">Catatan Lokasi (opsional)</label>
        <input
          id="wr-location-note"
          name="locationNote"
          type="text"
          maxLength={200}
          placeholder="Contoh: dekat tangga darurat"
          autoComplete="off"
          disabled={busy}
        />
      </div>

      <div className="wo-field">
        <label htmlFor="wr-building">
          Gedung <span className="wo-req">*</span>
        </label>
        <select
          id="wr-building"
          name="buildingId"
          value={buildingId}
          onChange={(e) => void changeBuilding(e.target.value)}
          required
          disabled={busy}
        >
          <option value="" disabled>
            Pilih gedung
          </option>
          {buildings.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.code ? `${opt.code} - ${opt.name}` : opt.name}
            </option>
          ))}
        </select>
      </div>

      <div className="wo-field">
        <label htmlFor="wr-floor">
          Lantai <span className="wo-req">*</span>
        </label>
        <select
          id="wr-floor"
          name="floorId"
          value={floorId}
          onChange={(e) => void changeFloor(e.target.value)}
          disabled={!buildingId || busy}
          required
        >
          <option value="" disabled>
            Pilih lantai
          </option>
          {floors.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.code ? `${opt.code} - ${opt.name}` : opt.name}
            </option>
          ))}
        </select>
        {!buildingId && <p className="wo-hint">Pilih gedung terlebih dahulu.</p>}
      </div>

      <div className="wo-field">
        <label htmlFor="wr-room">Ruang (opsional)</label>
        <select
          id="wr-room"
          name="roomId"
          value={roomId}
          onChange={(e) => setRoomId(e.target.value)}
          disabled={!floorId || busy}
        >
          <option value="">Tanpa ruang</option>
          {rooms.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.code ? `${opt.code} - ${opt.name}` : opt.name}
            </option>
          ))}
        </select>
        {!floorId && <p className="wo-hint">Pilih lantai untuk menampilkan daftar ruang.</p>}
      </div>

      <div className="wo-field">
        <label htmlFor="wr-asset-search">Cari Aset</label>
        <div className="wo-combobox">
          <input
            id="wr-asset-search"
            role="combobox"
            aria-expanded={assetOpen}
            aria-controls="wr-asset-listbox"
            aria-autocomplete="list"
            aria-invalid={false}
            autoComplete="off"
            placeholder="Cari kode atau nama aset..."
            value={assetQuery}
            onChange={(event) => onAssetInput(event.target.value)}
            onFocus={() => setAssetOpen(true)}
            onBlur={() => setAssetOpen(false)}
            onKeyDown={onAssetKeyDown}
            disabled={!floorId || busy}
          />
          <input id="wr-asset" name="assetId" type="hidden" value={assetId} readOnly />
          {assetOpen && (
            <ul className="wo-combobox-list" id="wr-asset-listbox" role="listbox">
              {assetLoading && <li className="wo-combobox-empty">Memuat aset...</li>}
              {!assetLoading && assetChoices.length === 0 && (
                <li className="wo-combobox-empty">
                  Tidak ada aset SELECTABLE di lokasi ini.
                </li>
              )}
              {!assetLoading &&
                assetChoices.map((asset, index) => (
                  <li
                    key={asset.id}
                    role="option"
                    aria-selected={assetId === String(asset.id)}
                    className={index === assetActiveIndex ? "is-active" : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setAssetActiveIndex(index)}
                    onClick={() => selectAssetOption(asset)}
                  >
                    <span className="wo-option-main">
                      {asset.assetCode} — {asset.assetName}
                    </span>
                    {(asset.typeName || asset.roomName) && (
                      <span className="wo-option-meta">
                        {[asset.typeName, asset.roomName].filter(Boolean).join(", ")}
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </div>
        <p className="wo-hint">
          Aset yang dapat dipilih berstatus ACTIVE atau OUT_OF_SERVICE. Kosongkan jika laporan tidak terkait aset tertentu.
        </p>
      </div>

      <div className="wo-field">
        <label htmlFor="wr-files">Foto Pendukung (opsional)</label>
        <input
          id="wr-files"
          name="wr-files"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          multiple
          disabled={busy}
        />
        <p className="wo-hint">
          JPEG, PNG, atau WEBP. Maksimal 5 file, 5 MB per file. Foto diunggah setelah Work Request tersimpan.
        </p>
      </div>

      <div className="wo-create-footer">
        <Link href="/work-request" className="wo-btn wo-btn-secondary">
          Batal
        </Link>
        <button type="submit" className="wo-btn wo-btn-primary" disabled={busy}>
          {busy && <span className="wo-spinner" aria-hidden="true" />}
          {busy ? "Mengirim..." : "Kirim Work Request"}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Detail actions
// ---------------------------------------------------------------------------

type ModalKind = "approve" | "reject" | "merge" | "link" | "convert" | "deleteAttachment" | null;

export function WrDetailActions({
  wr,
  canApprove,
  canReject,
  canMerge,
  canConvert,
  canLinkAsset,
  canUpload,
  canDeleteAnyAttachment,
  canUseAssetOptions,
  isRequester,
}: {
  wr: WrDetailDto;
  canApprove: boolean;
  canReject: boolean;
  canMerge: boolean;
  canConvert: boolean;
  canLinkAsset: boolean;
  canUpload: boolean;
  canDeleteAnyAttachment: boolean;
  canUseAssetOptions: boolean;
  isRequester: boolean;
}) {
  const router = useRouter();
  const [modal, setModal] = useState<ModalKind>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [priority, setPriority] = useState<WrPriority>(wr.priority);
  const [targetId, setTargetId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [assetOptions, setAssetOptions] = useState<
    { id: number; assetCode: string; assetName: string; typeName: string; roomName: string | null }[]
  >([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  const base = `/api/work-requests/${wr.id}`;

  function openModal(next: ModalKind) {
    setModal(next);
    setNote("");
    setReason("");
    setPriority(wr.priority);
    setTargetId("");
    setAssetId(wr.asset ? String(wr.asset.id) : "");
    setDeleteTargetId(null);
    setError(null);
    setNotice(null);
    if (next === "link" && canUseAssetOptions) {
      void fetchAssetOptions(wr.buildingId, wr.floorId).then(setAssetOptions);
    }
  }

  function askDeleteAttachment(id: number) {
    setModal("deleteAttachment");
    setDeleteTargetId(id);
    setError(null);
    setNotice(null);
  }

  async function run(action: () => Promise<{ ok: true; data: unknown } | { ok: false; code: string; message: string }>, success: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setModal(null);
    setNotice(success);
    router.refresh();
  }

  function submitApprove(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(
      () =>
        apiRequest(`${base}/approve`, "POST", {
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(priority !== wr.priority ? { priority } : {}),
        }),
      "Work Request disetujui.",
    );
  }

  function submitReject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setError("Alasan penolakan wajib diisi minimal 5 karakter.");
      return;
    }
    void run(() => apiRequest(`${base}/reject`, "POST", { reason: reason.trim() }), "Work Request ditolak.");
  }

  function submitMerge(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number.parseInt(targetId, 10);
    if (!Number.isInteger(target) || target <= 0) {
      setError("Nomor Work Request target tidak valid.");
      return;
    }
    if (target === wr.id) {
      setError("Work Request tidak dapat digabung ke dirinya sendiri.");
      return;
    }
    void run(
      () =>
        apiRequest(`${base}/merge`, "POST", {
          targetId: target,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      "Work Request berhasil digabung.",
    );
  }

  function submitLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = assetId.trim() === "" ? null : Number.parseInt(assetId, 10);
    if (parsed !== null && (!Number.isInteger(parsed) || parsed <= 0)) {
      setError("ID aset tidak valid.");
      return;
    }
    void run(() => apiRequest(`${base}/asset`, "PATCH", { assetId: parsed }), "Tautan aset diperbarui.");
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0 || uploading) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    let successCount = 0;
    let failMessage: string | null = null;
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file);
      try {
        const response = await fetch(`${base}/attachments`, { method: "POST", body: fd });
        if (!response.ok) {
          const json: unknown = await response.json().catch(() => null);
          failMessage = parseApiError(response.status, json).message;
          break;
        }
        successCount += 1;
      } catch {
        failMessage = ERROR_LABELS.NETWORK_ERROR;
        break;
      }
    }
    setUploading(false);
    if (successCount > 0) {
      setNotice(`${successCount} lampiran berhasil diunggah.`);
      router.refresh();
    }
    if (failMessage) setError(failMessage);
  }

  async function convertToWo() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await apiRequest(`${base}/convert`, "POST", {});
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setModal(null);
    const created =
      result.data && typeof result.data === "object" && !Array.isArray(result.data)
        ? (result.data as { id?: number })
        : undefined;
    if (created?.id) {
      setNotice("Work Request berhasil dikonversi menjadi Work Order.");
      router.push(`/work-order/${created.id}`);
    } else {
      setNotice("Work Request berhasil dikonversi menjadi Work Order.");
      router.refresh();
    }
  }

  async function deleteAttachment(id: number) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await apiRequest(`${base}/attachments/${id}`, "DELETE");
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setModal(null);
    setDeleteTargetId(null);
    setNotice("Lampiran dihapus.");
    router.refresh();
  }

  function submitDeleteAttachment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleteTargetId === null) return;
    void deleteAttachment(deleteTargetId);
  }

  const canDeleteAttachment = () =>
    canDeleteAnyAttachment || (isRequester && wr.status === "NEW");
  const statusLocked = ["CONVERTED", "MERGED", "REJECTED"].includes(wr.status);
  const deleteTarget = wr.attachments.find((att) => att.id === deleteTargetId) ?? null;
  const hasTriageAction = canReject || canMerge || canLinkAsset || canConvert;
  const modalTitle =
    modal === "approve"
      ? "Setujui Work Request"
      : modal === "reject"
        ? "Tolak Work Request"
        : modal === "merge"
          ? "Gabung Duplikat"
          : modal === "link"
            ? wr.asset
              ? "Ubah Aset"
              : "Tautkan Aset"
            : modal === "convert"
              ? "Konversi ke Work Order"
              : "Hapus Lampiran";

  return (
    <div className="wr-detail-actions wrx-actions">
      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}
      {error && !modal && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="detail-actions wr-action-row wrx-action-row">
        {canApprove && (
          <button type="button" className="primary-button" onClick={() => openModal("approve")}>
            Setujui
          </button>
        )}
        {canReject && (
          <button type="button" className="danger-button" onClick={() => openModal("reject")}>
            Tolak
          </button>
        )}
        {canMerge && (
          <button type="button" className="secondary-button" onClick={() => openModal("merge")}>
            Gabung Duplikat
          </button>
        )}
        {canLinkAsset && !statusLocked && (
          <button type="button" className="secondary-button" onClick={() => openModal("link")}>
            {wr.asset ? "Ubah Aset" : "Tautkan Aset"}
          </button>
        )}
        {canConvert && (
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() => openModal("convert")}
          >
            Konversi ke WO
          </button>
        )}
      </div>

      {wr.status === "NEW" && isRequester && !canApprove && hasTriageAction && (
        <p className="wrx-lock-note">Persetujuan terkunci: pembuat tidak dapat menyetujui Work Request sendiri.</p>
      )}
      {statusLocked && (
        <p className="wrx-lock-note">
          Work Request berstatus {STATUS_LABELS[wr.status]} terkunci dari perubahan status.
        </p>
      )}
      {!statusLocked &&
        !canApprove &&
        !canReject &&
        !canMerge &&
        !canLinkAsset &&
        !canConvert &&
        wr.status !== "NEW" && (
          <p className="wrx-lock-note">Tidak ada aksi transisi yang tersedia untuk peran Anda.</p>
        )}

      {canUpload && !statusLocked && (
        <div className="wrx-upload-box">
          <h3>Unggah Lampiran</h3>
          <p>JPEG, PNG, atau WEBP. Maksimal 5 lampiran, 5 MB per file.</p>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            multiple
            disabled={uploading}
            onChange={(e) => {
              void uploadFiles(e.target.files);
              e.target.value = "";
            }}
            aria-label="Pilih file lampiran"
          />
          {uploading && <small>Mengunggah...</small>}
        </div>
      )}

      {wr.attachments.length > 0 && (
        <div className="wrx-attachment-list">
          <h3 className="wrx-subhead">Lampiran ({wr.attachments.length}/5)</h3>
          {wr.attachments.map((att) => (
            <div key={att.id} className="wrx-attachment-row">
              <div className="wrx-attachment-info">
                <a
                  href={`${base}/attachments/${att.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="wrx-attachment-name"
                >
                  {att.originalName}
                </a>
                <span className="wrx-attachment-meta">
                  {(att.sizeBytes / 1024).toFixed(1)} KB · {att.uploadedBy.name}
                </span>
              </div>
              {canDeleteAttachment() && !statusLocked && (
                <button
                  type="button"
                  className="wrx-link-danger"
                  onClick={() => askDeleteAttachment(att.id)}
                  disabled={busy}
                >
                  Hapus
                </button>
              )}
            </div>
          ))}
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
          <div className="modal wrx-modal" role="dialog" aria-modal="true" aria-labelledby="wr-modal-title">
            <h2 id="wr-modal-title">{modalTitle}</h2>
            {modal !== "convert" && modal !== "deleteAttachment" && (
              <p>
                {wr.wrNumber} — {wr.building.name}, {wr.floor.name}
                {wr.room ? `, ${wr.room.name}` : ""}
              </p>
            )}
            {modal === "approve" && (
              <form onSubmit={submitApprove}>
                <div className="form-field">
                  <label htmlFor="wr-note">Catatan (opsional)</label>
                  <textarea id="wr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
                </div>
                <div className="form-field">
                  <label htmlFor="wr-approve-priority">Prioritas</label>
                  <select id="wr-approve-priority" value={priority} onChange={(e) => setPriority(e.target.value as WrPriority)}>
                    {WR_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={busy}>
                    Batal
                  </button>
                  <button type="submit" className="primary-button" disabled={busy}>
                    {busy ? "Memproses..." : "Setujui"}
                  </button>
                </div>
              </form>
            )}
            {modal === "reject" && (
              <form onSubmit={submitReject}>
                <div className="form-field">
                  <label htmlFor="wr-reason">Alasan penolakan (wajib)</label>
                  <textarea
                    id="wr-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    minLength={5}
                    maxLength={500}
                    rows={3}
                    required
                    autoFocus
                  />
                </div>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={busy}>
                    Batal
                  </button>
                  <button type="submit" className="danger-button" disabled={busy}>
                    {busy ? "Memproses..." : "Tolak"}
                  </button>
                </div>
              </form>
            )}
            {modal === "merge" && (
              <form onSubmit={submitMerge}>
                <div className="form-field">
                  <label htmlFor="wr-target">ID Work Request target</label>
                  <input
                    id="wr-target"
                    type="number"
                    min={1}
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    required
                    autoFocus
                  />
                  <small>Target harus di gedung yang sama dan berstatus NEW, APPROVED, atau CONVERTED.</small>
                </div>
                <div className="form-field">
                  <label htmlFor="wr-merge-note">Catatan (opsional)</label>
                  <textarea id="wr-merge-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} />
                </div>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={busy}>
                    Batal
                  </button>
                  <button type="submit" className="primary-button" disabled={busy}>
                    {busy ? "Memproses..." : "Gabung"}
                  </button>
                </div>
              </form>
            )}
            {modal === "link" && (
              <form onSubmit={submitLink}>
                <div className="form-field">
                  <label htmlFor="wr-link-asset">Aset</label>
                  {canUseAssetOptions ? (
                    <select id="wr-link-asset" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
                      <option value="">Tidak terkait aset</option>
                      {assetOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.assetCode} - {opt.assetName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="wr-link-asset"
                      type="number"
                      min={1}
                      value={assetId}
                      onChange={(e) => setAssetId(e.target.value)}
                      placeholder="ID aset (kosongkan untuk melepas)"
                    />
                  )}
                  <small>Kosongkan pilihan untuk melepas tautan aset.</small>
                </div>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={busy}>
                    Batal
                  </button>
                  <button type="submit" className="primary-button" disabled={busy}>
                    {busy ? "Memproses..." : "Simpan"}
                  </button>
                </div>
              </form>
            )}
            {modal === "convert" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void convertToWo();
                }}
              >
                <p>
                  Work Request {wr.wrNumber} akan dikonversi menjadi Work Order baru. Status Work Request
                  akan terkunci sebagai dikonversi ke WO.
                </p>
                <dl className="wrx-modal-summary">
                  <div>
                    <dt>Lokasi</dt>
                    <dd>
                      {wr.building.name}, {wr.floor.name}
                      {wr.room ? `, ${wr.room.name}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Prioritas</dt>
                    <dd>{PRIORITY_LABELS[wr.priority]}</dd>
                  </div>
                  <div>
                    <dt>Aset</dt>
                    <dd>{wr.asset ? `${wr.asset.code} — ${wr.asset.name}` : "Tidak terkait aset"}</dd>
                  </div>
                </dl>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={busy}>
                    Batal
                  </button>
                  <button type="submit" className="primary-button" disabled={busy} autoFocus>
                    {busy ? "Mengonversi..." : "Konversi ke WO"}
                  </button>
                </div>
              </form>
            )}
            {modal === "deleteAttachment" && (
              <form onSubmit={submitDeleteAttachment}>
                <p>
                  Lampiran {deleteTarget?.originalName ? `"${deleteTarget.originalName}"` : "ini"} akan dihapus
                  permanen dari Work Request ini.
                </p>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={busy}>
                    Batal
                  </button>
                  <button type="submit" className="danger-button" disabled={busy} autoFocus>
                    {busy ? "Menghapus..." : "Hapus Lampiran"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edit / correct form
// ---------------------------------------------------------------------------

export function WrEditForm({
  wr,
  buildings,
  canCorrect,
}: {
  wr: WrDetailDto;
  buildings: LookupOption[];
  canCorrect: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [floors, setFloors] = useState<LookupOption[]>([]);
  const [rooms, setRooms] = useState<LookupOption[]>([]);
  const [assets, setAssets] = useState<
    { id: number; assetCode: string; assetName: string; typeName: string; roomName: string | null }[]
  >([]);
  const [buildingId, setBuildingId] = useState(String(wr.buildingId));
  const [floorId, setFloorId] = useState(String(wr.floorId));
  const [roomId, setRoomId] = useState(wr.roomId ? String(wr.roomId) : "");
  const [assetId, setAssetId] = useState(wr.assetId ? String(wr.assetId) : "");
  const [assetQuery, setAssetQuery] = useState("");
  const assetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (assetTimerRef.current) clearTimeout(assetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!buildingId) return;
      const opts = await fetchLookup("floors", buildingId);
      if (!cancelled) setFloors(opts);
    })();
    return () => {
      cancelled = true;
    };
  }, [buildingId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!floorId) return;
      const opts = await fetchLookup("rooms", floorId);
      if (!cancelled) setRooms(opts);
    })();
    return () => {
      cancelled = true;
    };
  }, [floorId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!buildingId || !floorId) return;
      const opts = await fetchAssetOptions(Number(buildingId), Number(floorId), assetQuery);
      if (!cancelled) setAssets(opts);
    })();
    return () => {
      cancelled = true;
    };
  }, [buildingId, floorId, assetQuery]);

  function changeBuilding(value: string) {
    setBuildingId(value);
    setFloorId("");
    setRoomId("");
    setFloors([]);
    setRooms([]);
    setAssets([]);
    setAssetId("");
  }

  function changeFloor(value: string) {
    setFloorId(value);
    setRoomId("");
    setRooms([]);
    setAssets([]);
    setAssetId("");
  }

  function onAssetSearch(value: string) {
    setAssetQuery(value);
    if (assetTimerRef.current) clearTimeout(assetTimerRef.current);
    assetTimerRef.current = setTimeout(() => setAssetQuery(value), 300);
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
    const description = text("description");
    if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
      setError(`Deskripsi harus ${DESCRIPTION_MIN}–${DESCRIPTION_MAX} karakter.`);
      return;
    }
    const payload: Record<string, unknown> = {
      buildingId: Number(buildingId),
      floorId: Number(floorId),
      roomId: roomId ? Number(roomId) : null,
      assetId: assetId ? Number(assetId) : null,
      locationNote: nullable("locationNote"),
      description,
      priority: text("priority") || wr.priority,
      updatedAt: wr.updatedAt,
    };
    if (canCorrect) {
      const correctionReason = text("correctionReason");
      if (correctionReason.length < 5) {
        setError("Alasan koreksi wajib diisi minimal 5 karakter.");
        return;
      }
      payload.correctionReason = correctionReason;
    }
    setBusy(true);
    setError(null);
    const result = await apiRequest(`/api/work-requests/${wr.id}`, "PATCH", payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.push(`/work-request/${wr.id}`);
    router.refresh();
  }

  return (
    <form className="wrx-form" onSubmit={submit} noValidate aria-label={`Form ${canCorrect ? "koreksi" : "ubah"} Work Request`}>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      <p className="wrx-form-intro">
        Field bertanda <strong>*</strong> wajib diisi. Perubahan disimpan atas nama Anda dan tercatat di audit trail.
      </p>

      <section className="wrx-form-section" aria-labelledby="wr-edit-sec-ident">
        <div className="wrx-form-section-head">
          <span className="wrx-section-num wrx-num" aria-hidden="true">01</span>
          <div>
            <h2 id="wr-edit-sec-ident">Identifikasi &amp; Klasifikasi</h2>
            <p>Perbarui deskripsi masalah dan prioritas laporan.</p>
          </div>
          <span className="wrx-draft-pill">{canCorrect ? "Mode koreksi" : "Mode ubah"}</span>
        </div>
        <div className="form-grid">
          <div className="form-field form-field-full">
            <label htmlFor="wr-edit-description">Deskripsi Masalah *</label>
            <textarea
              id="wr-edit-description"
              name="description"
              rows={4}
              minLength={DESCRIPTION_MIN}
              maxLength={DESCRIPTION_MAX}
              required
              defaultValue={wr.description}
            />
            <small>
              {DESCRIPTION_MIN}–{DESCRIPTION_MAX} karakter.
            </small>
          </div>
          <div className="form-field">
            <label htmlFor="wr-edit-priority">Prioritas</label>
            <select id="wr-edit-priority" name="priority" defaultValue={wr.priority}>
              {WR_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="wr-edit-location-note">Catatan Lokasi (opsional)</label>
            <input
              id="wr-edit-location-note"
              name="locationNote"
              type="text"
              maxLength={200}
              defaultValue={wr.locationNote ?? ""}
            />
          </div>
        </div>
      </section>

      <section className="wrx-form-section" aria-labelledby="wr-edit-sec-loc">
        <div className="wrx-form-section-head">
          <span className="wrx-section-num wrx-num" aria-hidden="true">02</span>
          <div>
            <h2 id="wr-edit-sec-loc">Lokasi</h2>
            <p>Gedung dan lantai wajib dipilih; ruang bersifat opsional.</p>
          </div>
        </div>
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="wr-edit-building">Gedung *</label>
            <select
              id="wr-edit-building"
              name="buildingId"
              value={buildingId}
              onChange={(e) => changeBuilding(e.target.value)}
              required
            >
              <option value="" disabled>
                Pilih gedung
              </option>
              {buildings.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code ? `${opt.code} - ${opt.name}` : opt.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="wr-edit-floor">Lantai *</label>
            <select
              id="wr-edit-floor"
              name="floorId"
              value={floorId}
              onChange={(e) => changeFloor(e.target.value)}
              disabled={!buildingId}
              required
            >
              <option value="" disabled>
                Pilih lantai
              </option>
              {floors.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code ? `${opt.code} - ${opt.name}` : opt.name}
                </option>
              ))}
            </select>
            {!buildingId && <small>Pilih gedung terlebih dahulu.</small>}
          </div>
          <div className="form-field">
            <label htmlFor="wr-edit-room">Ruang (opsional)</label>
            <select
              id="wr-edit-room"
              name="roomId"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              disabled={!floorId}
            >
              <option value="">Tanpa ruang</option>
              {rooms.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code ? `${opt.code} - ${opt.name}` : opt.name}
                </option>
              ))}
            </select>
            {!floorId && <small>Pilih lantai untuk menampilkan daftar ruang.</small>}
          </div>
        </div>
      </section>

      <section className="wrx-form-section" aria-labelledby="wr-edit-sec-asset">
        <div className="wrx-form-section-head">
          <span className="wrx-section-num wrx-num" aria-hidden="true">03</span>
          <div>
            <h2 id="wr-edit-sec-asset">Aset</h2>
            <p>Opsional untuk fasilitas umum. Aset harus berada di gedung yang sama.</p>
          </div>
        </div>
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="wr-edit-asset-search">Cari Aset</label>
            <input
              id="wr-edit-asset-search"
              type="search"
              placeholder={floorId ? "Cari kode atau nama aset..." : "Pilih lantai terlebih dahulu"}
              value={assetQuery}
              onChange={(e) => onAssetSearch(e.target.value)}
              disabled={!floorId}
              autoComplete="off"
            />
          </div>
          <div className="form-field">
            <label htmlFor="wr-edit-asset">Aset Terkait (opsional)</label>
            <select
              id="wr-edit-asset"
              name="assetId"
              value={assetId}
              onChange={(e) => setAssetId(e.target.value)}
              disabled={!floorId}
            >
              <option value="">Tidak terkait aset</option>
              {wr.asset && !assets.some((a) => a.id === wr.asset?.id) && (
                <option value={wr.asset.id}>
                  {wr.asset.code} - {wr.asset.name}
                </option>
              )}
              {assets.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.assetCode} - {opt.assetName}
                  {opt.roomName ? ` (${opt.roomName})` : ""}
                </option>
              ))}
            </select>
            <small>Kosongkan jika laporan tidak terkait aset tertentu.</small>
          </div>
        </div>
      </section>

      <section className="wrx-form-section" aria-labelledby="wr-edit-sec-attach">
        <div className="wrx-form-section-head">
          <span className="wrx-section-num wrx-num" aria-hidden="true">04</span>
          <div>
            <h2 id="wr-edit-sec-attach">Masalah &amp; Lampiran</h2>
            <p>Lampiran foto dikelola dari halaman detail Work Request.</p>
          </div>
        </div>
        <div className="form-grid">
          {canCorrect ? (
            <div className="form-field form-field-full">
              <label htmlFor="wr-correction-reason">Alasan Koreksi (wajib) *</label>
              <textarea
                id="wr-correction-reason"
                name="correctionReason"
                rows={3}
                minLength={5}
                maxLength={500}
                required
              />
              <small>Koreksi data oleh Admin wajib menyertakan alasan.</small>
            </div>
          ) : (
            <p className="wrx-empty-inline form-field-full">
              {wr.attachments.length > 0
                ? `${wr.attachments.length} lampiran terpasang. Buka halaman detail untuk menambah atau menghapus lampiran.`
                : "Belum ada lampiran. Buka halaman detail untuk mengunggah foto pendukung."}
            </p>
          )}
        </div>
      </section>

      <div className="wrx-form-actions">
        <Link href={`/work-request/${wr.id}`} className="secondary-button">
          Batal
        </Link>
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "Menyimpan..." : "Simpan Perubahan"}
        </button>
      </div>
    </form>
  );
}

export { STATUS_LABELS };
