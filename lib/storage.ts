import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uploadRoot(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  if (!configured) {
    throw new Error("UPLOAD_DIR is not configured");
  }
  const root = path.resolve(/*turbopackIgnore: true*/ process.cwd(), configured);
  const forbiddenRoots = [
    path.resolve(process.cwd(), "public"),
    path.resolve(process.cwd(), ".next"),
  ];
  for (const forbidden of forbiddenRoots) {
    if (root === forbidden || root.startsWith(`${forbidden}${path.sep}`)) {
      throw new Error("UPLOAD_DIR must be outside public/ and .next/");
    }
  }
  return root;
}

function safePath(key: string): string {
  if (
    !key ||
    key.includes("/") ||
    key.includes("\\") ||
    key.includes("..") ||
    !UUID_PATTERN.test(key)
  ) {
    throw new Error("Invalid storage key");
  }
  const root = uploadRoot();
  const filePath = path.resolve(/*turbopackIgnore: true*/ root, key);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid storage key");
  }
  return filePath;
}

export async function put(key: string, buffer: Buffer): Promise<void> {
  const filePath = safePath(key);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, buffer);
}

export async function get(key: string): Promise<Buffer> {
  return readFile(safePath(key));
}

export async function remove(key: string): Promise<void> {
  try {
    await unlink(safePath(key));
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return;
    }
    throw error;
  }
}
