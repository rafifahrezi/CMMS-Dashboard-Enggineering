import { NextResponse } from "next/server";

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export function jsonError(
  status: number,
  code: string,
  message?: string,
): NextResponse {
  return NextResponse.json(
    { error: code, ...(message ? { message } : {}) },
    { status },
  );
}

export function unauthenticated(): NextResponse {
  return jsonError(401, "UNAUTHENTICATED");
}

export function forbidden(): NextResponse {
  return jsonError(403, "FORBIDDEN");
}

export async function readJsonBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}
