import {
  sanitizeOriginalName,
  sniffImage,
  validateUploadSize,
  type SniffedMime,
} from "@/lib/uploads";
import { MAX_ATTACHMENT_SIZE_BYTES } from "@/lib/work-orders/rules";

export type { SniffedMime };
export { sanitizeOriginalName };

export function sniffImageMime(buffer: Buffer): SniffedMime | null {
  return sniffImage(buffer);
}

export function validateAttachmentSize(sizeBytes: number): boolean {
  return validateUploadSize(sizeBytes, MAX_ATTACHMENT_SIZE_BYTES);
}
