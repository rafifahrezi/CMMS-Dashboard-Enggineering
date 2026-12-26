import { guardMutation } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/security/request-meta";
import { MAX_CONTENT_LENGTH } from "@/lib/work-requests/rules";
import { addAttachment, wrErrorResponse } from "@/lib/work-requests/service";

function parseId(raw: string): number | null {
  const parsed = Number.parseInt(raw, 10);
  return /^\d+$/.test(raw) && Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await guardMutation(request);
  if (auth.response) return auth.response;
  const { id: rawId } = await context.params;
  const id = parseId(rawId);
  if (id === null) {
    return wrErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Request tidak ditemukan" });
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (Number.isFinite(length) && length > MAX_CONTENT_LENGTH) {
      return wrErrorResponse({ ok: false, code: "FILE_TOO_LARGE", message: "Ukuran file maksimum 5 MB" });
    }
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Body multipart tidak valid" });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return wrErrorResponse({ ok: false, code: "INVALID_INPUT", message: "File wajib diunggah", details: { field: "file" } });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const result = await addAttachment(
    auth.ctx,
    id,
    {
      buffer,
      originalName: file.name,
      declaredType: file.type,
    },
    getRequestMeta(request),
  );
  if (!result.ok) return wrErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
