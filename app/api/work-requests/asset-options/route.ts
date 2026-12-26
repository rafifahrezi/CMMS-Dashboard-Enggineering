import { guard } from "@/lib/auth/guard";
import { jsonOk } from "@/lib/http";
import { searchSelectableAssets } from "@/lib/assets/service";
import { wrErrorResponse } from "@/lib/work-requests/service";

function parsePositive(raw: string | null): number | undefined | null {
  if (raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(request: Request) {
  const auth = await guard("wr:create", request);
  if (auth.response) return auth.response;

  const params = new URL(request.url).searchParams;
  const buildingId = parsePositive(params.get("buildingId"));
  const floorId = parsePositive(params.get("floorId"));
  const roomId = parsePositive(params.get("roomId"));
  if (buildingId === undefined || buildingId === null) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "buildingId tidak valid" });
  }
  if (floorId === undefined || floorId === null) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "floorId wajib diisi" });
  }
  if (roomId === null) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "roomId tidak valid" });
  }
  const qRaw = params.get("q");
  if (qRaw !== null && qRaw.length > 100) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "q maksimum 100 karakter" });
  }

  const rows = await searchSelectableAssets(auth.ctx, {
    buildingId,
    floorId,
    roomId,
    q: qRaw?.trim() || undefined,
  });
  const response = jsonOk({ data: rows });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
