import { guardMutation } from "@/lib/auth/guard";
import { getRequestMeta } from "@/lib/security/request-meta";
import { MAX_CONTENT_LENGTH } from "@/lib/work-orders/rules";
import { photoKindSchema } from "@/lib/work-orders/schemas";
import { addAttachment, woErrorResponse } from "@/lib/work-orders/service";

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
    return woErrorResponse({ ok: false, code: "NOT_FOUND", message: "Work Order tidak ditemukan" });
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (Number.isFinite(length) && length > MAX_CONTENT_LENGTH) {
      return woErrorResponse({ ok: false, code: "FILE_TOO_LARGE", message: "Ukuran file maksimum 5 MB" });
    }
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Body multipart tidak valid" });
  }
  const kind = photoKindSchema.safeParse(form.get("kind"));
  if (!kind.success) {
    return woErrorResponse({ ok: false, code: "INVALID_INPUT", message: "Jenis foto tidak valid" });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return woErrorResponse({
      ok: false,
      code: "INVALID_INPUT",
      message: "File wajib diunggah",
      details: { field: "file" },
    });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const result = await addAttachment(
    auth.ctx,
    id,
    { buffer, originalName: file.name, declaredType: file.type, kind: kind.data },
    getRequestMeta(request),
  );
  if (!result.ok) return woErrorResponse(result);
  return Response.json({ data: result.data }, { status: 201 });
}
