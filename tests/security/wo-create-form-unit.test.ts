import test from "node:test";
import assert from "node:assert/strict";

import {
  buildWoCreatePayload,
  emptyWoCreateForm,
  formatRupiah,
  formatWibLabel,
  formErrorsFromZod,
  sanitizeRupiah,
  wibToIso,
  woCreateFormSchema,
} from "../../app/work-order/new/create-form-schema";

function validValues() {
  return {
    ...emptyWoCreateForm(),
    woType: "CM" as const,
    assetId: 7,
    assetLabel: "AHU-01 — Air Handling Unit",
    buildingSnapshot: "Gedung Utama • Lt. 3",
    title: "  Perbaikan kebocoran pipa drain AC  ",
    priority: "HIGH" as const,
    dueDate: "2026-12-29T17:00",
    estimatedCost: "1500000",
    flags: { isEmergency: false, requiresShutdown: true },
  };
}

test("form schema accepts a complete form", () => {
  const parsed = woCreateFormSchema.safeParse(validValues());
  assert.ok(parsed.success);
});

test("form schema reports asset, title, date, and cost errors", () => {
  const parsed = woCreateFormSchema.safeParse({
    ...emptyWoCreateForm(),
    title: "",
    dueDate: "29/12/2026",
    estimatedCost: "1.500.000",
  });
  assert.equal(parsed.success, false);
  if (parsed.success) return;
  const errors = formErrorsFromZod(parsed.error);
  assert.equal(errors.assetId, "Aset wajib dipilih.");
  assert.equal(errors.title, "Judul pekerjaan wajib diisi.");
  assert.equal(errors.dueDate, "Format jatuh tempo tidak valid.");
  assert.equal(errors.estimatedCost, "Estimasi biaya harus angka >= 0.");
});

test("title enforces the server minimum of three characters", () => {
  const parsed = woCreateFormSchema.safeParse({ ...validValues(), title: " AC " });
  assert.equal(parsed.success, false);
});

test("rupiah input keeps digits, caps length, and formats thousands", () => {
  assert.equal(sanitizeRupiah("Rp 1.500.000"), "1500000");
  assert.equal(sanitizeRupiah("0001200"), "1200");
  assert.equal(formatRupiah("1500000"), "1.500.000");
  assert.equal(formatRupiah("0"), "0");
  assert.equal(formatRupiah(""), "");
});

test("WIB helpers produce ISO +07:00 and an Indonesian label", () => {
  assert.equal(wibToIso("2026-12-29T17:00"), "2026-12-29T17:00:00+07:00");
  assert.equal(wibToIso(""), null);
  assert.equal(formatWibLabel("2026-12-29T17:00"), "29 Des 2026, 17:00 WIB");
});

test("payload maps form values to the strict createSchema contract", () => {
  const parsed = woCreateFormSchema.safeParse(validValues());
  assert.ok(parsed.success);
  if (!parsed.success) return;
  const payload = buildWoCreatePayload(parsed.data);
  assert.deepEqual(payload, {
    type: "CM",
    assetId: 7,
    title: "Perbaikan kebocoran pipa drain AC",
    priority: "HIGH",
    dueAt: "2026-12-29T17:00:00+07:00",
    estimatedCost: "1500000",
    requiresShutdown: true,
    isEmergency: false,
  });
  assert.equal("buildingSnapshot" in payload, false);
});

test("empty optional date and cost map to null", () => {
  const parsed = woCreateFormSchema.safeParse({ ...validValues(), dueDate: "", estimatedCost: "" });
  assert.ok(parsed.success);
  if (!parsed.success) return;
  const payload = buildWoCreatePayload(parsed.data);
  assert.equal(payload.dueAt, null);
  assert.equal(payload.estimatedCost, null);
});
