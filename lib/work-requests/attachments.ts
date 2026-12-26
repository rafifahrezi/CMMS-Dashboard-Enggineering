import {
  deleteUploadFile,
  readUploadFile,
  sanitizeOriginalName,
  sniffImage,
  validateUploadSize,
  writeUploadFile,
  type SniffedMime,
} from "@/lib/uploads";
import { MAX_ATTACHMENT_SIZE_BYTES } from "@/lib/work-requests/rules";

export type { SniffedMime };
export { sanitizeOriginalName };

export function sniffImageMime(buffer: Buffer): SniffedMime | null {
  return sniffImage(buffer);
}

export function validateAttachmentSize(sizeBytes: number): boolean {
  return validateUploadSize(sizeBytes, MAX_ATTACHMENT_SIZE_BYTES);
}

export async function writeAttachmentFile(key: string, buffer: Buffer): Promise<void> {
  await writeUploadFile(key, buffer);
}

export async function readAttachmentFile(key: string): Promise<Buffer> {
  return readUploadFile(key);
}

export async function deleteAttachmentFile(key: string): Promise<void> {
  await deleteUploadFile(key);
}
