import { jsonError } from "@/lib/http";
import type { MasterErrorCode, MasterResult } from "@/lib/master/service";

const STATUS_BY_CODE: Record<MasterErrorCode, number> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 422,
  DUPLICATE: 409,
  IN_USE: 409,
  CONFIRM_REQUIRED: 409,
  PARENT_INACTIVE: 409,
  PARENT_NOT_FOUND: 404,
  STALE: 409,
  CONFLICT: 409,
};

export function masterErrorResponse(
  result: Extract<MasterResult<unknown>, { ok: false }>,
) {
  return jsonError(STATUS_BY_CODE[result.code], result.code, result.message);
}
