"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type PartUsage = {
  partId: number;
  qty: number;
  part: { id: number; code: string; name: string; unit: string };
  building: { id: number; code: string; name: string };
  createdBy: { id: number; name: string } | null;
  createdAt: string;
};

type PartOption = {
  id: number;
  code: string;
  name: string;
  unit: string;
  isActive: boolean;
};

export default function WoPartsPanel({
  woId,
  partsUsed,
  partOptions,
  canEdit,
  canOpenInventory,
}: {
  woId: number;
  partsUsed: PartUsage[];
  partOptions: PartOption[];
  canEdit: boolean;
  canOpenInventory: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [qtyDraft, setQtyDraft] = useState<Record<number, string>>(
    Object.fromEntries(partsUsed.map((part) => [part.partId, String(part.qty)])),
  );

  async function request(url: string, method: string, body?: Record<string, unknown>) {
    try {
      const response = await fetch(url, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const errorValue =
          json && typeof json === "object" && !Array.isArray(json)
            ? (json as { error?: string | { code?: string; message?: string } }).error
            : undefined;
        if (typeof errorValue === "string") {
          return { ok: false as const, message: errorValue };
        }
        return {
          ok: false as const,
          message: errorValue?.message ?? "Terjadi kesalahan.",
        };
      }
      return { ok: true as const };
    } catch {
      return { ok: false as const, message: "Gagal menghubungi server." };
    }
  }

  async function addPart(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fd = new FormData(form);
    const partId = Number.parseInt(String(fd.get("partId") ?? ""), 10);
    const qty = Number.parseInt(String(fd.get("qty") ?? ""), 10);
    if (!Number.isInteger(partId) || !Number.isInteger(qty) || qty < 1) {
      setError("Pilih part dan isi qty positif.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await request(`/api/work-orders/${woId}/parts`, "POST", { partId, qty });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage("Part tercatat dan stok telah dikurangi.");
    form.reset();
    router.refresh();
  }

  async function updateQty(partId: number) {
    if (busy) return;
    const qty = Number.parseInt(qtyDraft[partId] ?? "", 10);
    if (!Number.isInteger(qty) || qty < 1) {
      setError("Qty harus bilangan bulat positif.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await request(`/api/work-orders/${woId}/parts/${partId}`, "PATCH", { qty });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage("Qty pemakaian part diperbarui.");
    router.refresh();
  }

  async function removePart(partId: number) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await request(`/api/work-orders/${woId}/parts/${partId}`, "DELETE");
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setMessage("Pemakaian part dibatalkan dan stok dikembalikan.");
    router.refresh();
  }

  return (
    <div className="wo-parts-panel">
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="alert alert-success" role="status">
          {message}
        </div>
      )}

      {partsUsed.length === 0 ? (
        <p className="wo-muted">Belum ada part yang dipakai pada Work Order ini.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table inv-table">
            <thead>
              <tr>
                <th>Part</th>
                <th>Gedung</th>
                <th>Qty</th>
                <th>Dicatat Oleh</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {partsUsed.map((usage) => (
                <tr key={usage.partId}>
                  <td>
                    {canOpenInventory ? (
                      <Link href={`/inventory/parts/${usage.partId}`}>
                        <strong>{usage.part.code}</strong>
                      </Link>
                    ) : (
                      <strong>{usage.part.code}</strong>
                    )}
                    <small>{usage.part.name}</small>
                  </td>
                  <td>{usage.building.name}</td>
                  <td>
                    {canEdit ? (
                      <input
                        aria-label={`Qty ${usage.part.code}`}
                        type="number"
                        min="1"
                        value={qtyDraft[usage.partId] ?? String(usage.qty)}
                        onChange={(event) =>
                          setQtyDraft((current) => ({
                            ...current,
                            [usage.partId]: event.target.value,
                          }))
                        }
                      />
                    ) : (
                      `${usage.qty} ${usage.part.unit}`
                    )}
                  </td>
                  <td>{usage.createdBy?.name ?? "—"}</td>
                  <td>
                    {canEdit ? (
                      <div className="inv-decision">
                        <div className="pm-inline-action">
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => updateQty(usage.partId)}
                            disabled={busy}
                          >
                            Simpan Qty
                          </button>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => removePart(usage.partId)}
                            disabled={busy}
                          >
                            Batalkan
                          </button>
                        </div>
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canEdit && (
        <details className="pm-collapsible wo-part-add">
          <summary>+ Pakai Part (kurangi stok gedung WO)</summary>
          <form className="asset-form wr-mobile-form" onSubmit={addPart}>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="wo-part-select">Part *</label>
                <select id="wo-part-select" name="partId" required defaultValue="">
                  <option value="" disabled>
                    Pilih part
                  </option>
                  {partOptions.map((part) => (
                    <option key={part.id} value={part.id}>
                      {part.code} — {part.name} ({part.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="wo-part-qty">Qty *</label>
                <input id="wo-part-qty" name="qty" type="number" min="1" required />
              </div>
            </div>
            <p className="form-hint">
              Stok dikurangi dari gedung Work Order dalam transaksi yang sama. Stok tidak mencukupi
              akan menolak pencatatan (409).
            </p>
            <div className="wr-filter-actions">
              <button type="submit" className="primary-button" disabled={busy}>
                {busy ? "Memproses..." : "Catat Pemakaian Part"}
              </button>
            </div>
          </form>
        </details>
      )}
    </div>
  );
}
