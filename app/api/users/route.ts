import { guard, guardMutation } from "@/lib/auth/guard";
import { jsonError, jsonOk, readJsonBody } from "@/lib/http";
import { getRequestMeta } from "@/lib/security/request-meta";
import { parseUserListFilters } from "@/lib/users/where";
import { createUserSchema } from "@/lib/users/schemas";
import { createUser, listUsers } from "@/services/user.service";

export async function GET(request: Request) {
  const result = await guard("user.view", request);
  if (result.response) return result.response;
  const url = new URL(request.url);
  const parsed = parseUserListFilters(url.searchParams);
  if (parsed.invalid) return jsonError(400, "INVALID_INPUT");
  const list = await listUsers(result.ctx, parsed.filters);
  if (!list.ok) return jsonError(403, list.code);
  return jsonOk({
    users: list.users,
    total: list.total,
    page: list.page,
    pageSize: list.pageSize,
    scope: { global: result.ctx.globalBuildingScope },
  });
}

export async function POST(request: Request) {
  const result = await guardMutation(request, "user.create");
  if (result.response) return result.response;
  const body = await readJsonBody(request);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "INVALID_INPUT");
  const created = await createUser(
    result.ctx,
    parsed.data,
    getRequestMeta(request),
  );
  if (!created.ok) {
    const status = created.code === "DUPLICATE_USER" ? 409 : 400;
    return jsonError(status, created.code, created.message);
  }
  // The temporary password is returned exactly once and never persisted in logs.
  return jsonOk(
    {
      user: created.user,
      ...(created.temporaryPassword
        ? { temporaryPassword: created.temporaryPassword }
        : {}),
    },
    201,
  );
}
