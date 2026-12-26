import { get, put, remove } from "@/lib/storage";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SniffedMime = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

function startsWithBytes(buffer: Buffer, bytes: readonly number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buffer[offset + i] !== bytes[i]) return false;
  }
  return true;
}

/** Detect image MIME type from magic bytes only. Returns null for anything else. */
export function sniffImage(buffer: Buffer): SniffedMime | null {
  if (startsWithBytes(buffer, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (
    startsWithBytes(buffer, [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ])
  ) {
    return "image/png";
  }
  if (
    startsWithBytes(buffer, [0x52, 0x49, 0x46, 0x46]) &&
    startsWithBytes(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }
  return null;
}

/** Strip any path component and control characters; cap at 100 chars. */
export function sanitizeOriginalName(value: string | null | undefined): string {
  const raw = value ?? "";
  const withoutPath = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = withoutPath.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  const result = cleaned.slice(0, 100);
  return result || "attachment";
}

export function validateUploadSize(sizeBytes: number, maxBytes: number): boolean {
  return sizeBytes >= 0 && sizeBytes <= maxBytes;
}

export async function writeUploadFile(key: string, buffer: Buffer): Promise<void> {
  await put(key, buffer);
}

export async function readUploadFile(key: string): Promise<Buffer> {
  return get(key);
}

export async function deleteUploadFile(key: string): Promise<void> {
  await remove(key);
}
