import { createHash, randomBytes } from "node:crypto";

/** Cryptographically secure opaque token (base64url). */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** SHA-256 hex digest for storing session / reset / recovery tokens. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Normalize and hash a login identifier so the raw email/username is not logged. */
export function hashIdentifier(identifier: string): string {
  return createHash("sha256")
    .update(identifier.trim().toLowerCase(), "utf8")
    .digest("hex");
}
