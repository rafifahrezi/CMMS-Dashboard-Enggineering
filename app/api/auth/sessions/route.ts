import { getOwnSessions } from "@/lib/auth/account";
import { guard } from "@/lib/auth/guard";
import { jsonOk } from "@/lib/http";

export async function GET() {
  const result = await guard();
  if (result.response) return result.response;
  const sessions = await getOwnSessions(result.ctx.userId, result.ctx.sessionId);
  return jsonOk({ sessions });
}
