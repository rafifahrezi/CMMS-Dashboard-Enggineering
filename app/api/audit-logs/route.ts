import { guard } from "@/lib/auth/guard";
import { jsonError, jsonOk } from "@/lib/http";
import { listAuditLogs } from "@/services/user.service";

export async function GET(request: Request) {
  const result = await guard("audit.view", request);
  if (result.response) return result.response;
  const url = new URL(request.url);
  const actorId = url.searchParams.get("actorUserId");
  let actorUserId: number | undefined;
  if (actorId !== null && actorId !== "") {
    const parsedActor = Number.parseInt(actorId, 10);
    if (!Number.isInteger(parsedActor) || parsedActor <= 0) {
      return jsonError(400, "INVALID_INPUT");
    }
    actorUserId = parsedActor;
  }
  const action = url.searchParams.get("action")?.trim() || undefined;
  const entityType = url.searchParams.get("entityType")?.trim() || undefined;
  const fromRaw = url.searchParams.get("from");
  const toRaw = url.searchParams.get("to");
  const from = fromRaw ? new Date(fromRaw.length === 10 ? `${fromRaw}T00:00:00.000Z` : fromRaw) : undefined;
  const to = toRaw ? new Date(toRaw.length === 10 ? `${toRaw}T23:59:59.999Z` : toRaw) : undefined;
  if ((fromRaw && !Number.isFinite(from?.getTime())) || (toRaw && !Number.isFinite(to?.getTime()))) {
    return jsonError(400, "INVALID_INPUT");
  }
  const page = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const pageSizeParam = url.searchParams.get("pageSize");
  const pageSize = pageSizeParam ? Number.parseInt(pageSizeParam, 10) : 20;

  const logs = await listAuditLogs(result.ctx, {
    actorUserId,
    action,
    entityType,
    from,
    to,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize: Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 20,
  });
  if (!logs.ok) {
    return jsonError(logs.code === "INVALID_INPUT" ? 400 : 403, logs.code);
  }
  return jsonOk(logs);
}
