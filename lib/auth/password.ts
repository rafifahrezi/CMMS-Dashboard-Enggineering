import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { authConfig } from "@/lib/auth/config";

// Argon2id parameters (OWASP baseline: 19 MiB, t=2, p=1).
// `algorithm` is omitted because the library default is Argon2id (2); the
// enum is ambient-const and cannot be referenced under isolatedModules.
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

const COMMON_PASSWORDS = new Set([
  "password",
  "password123",
  "password1234",
  "passwordpassword",
  "123456789012",
  "1234567890123",
  "12345678901234",
  "qwertyuiop12",
  "qwertyuiop123",
  "qwertyuiop1234",
  "qwerty123456",
  "qwerty12345678",
  "administrator",
  "administrator1",
  "administrator123",
  "iloveyou1234",
  "letmein12345",
  "welcome12345",
  "welcome123456",
  "abc123456789",
  "abcd12345678",
  "passw0rd1234",
  "p@ssw0rd1234",
  "changeme1234",
  "adminadmin12",
  "admin1234567",
  "engineerpu12",
  "engineerpu123",
  "cmmscmmscmms",
  "rahasia12345",
  "indonesia123",
  "bismillah123",
]);

export function validatePasswordPolicy(password: string): string | null {
  if (password.length < authConfig.passwordMinLength) {
    return `Password minimal ${authConfig.passwordMinLength} karakter`;
  }
  if (password.length > authConfig.passwordMaxLength) {
    return `Password maksimal ${authConfig.passwordMaxLength} karakter`;
  }
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(password)) {
    return "Password terlalu umum atau mudah ditebak";
  }
  // Reject trivial sequences like "123456789012" / "abcdefghijkl".
  if (/^(?:0123456789|1234567890|abcdefghijkl|qwertyuiopas)/.test(lower)) {
    return "Password terlalu umum atau mudah ditebak";
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** One-time temporary password that satisfies the configured policy. */
export function generateTemporaryPassword(): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `Pu-${randomBytes(12).toString("base64url")}!9`;
    if (!validatePasswordPolicy(candidate)) return candidate;
  }
  throw new Error("Unable to generate a policy-compliant temporary password");
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | null = null;

/** Hash used to equalize timing when an account does not exist. */
export function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash("dummy-password-for-timing-only", ARGON2_OPTIONS);
  }
  return dummyHashPromise;
}

export function isArgon2idHash(passwordHash: string): boolean {
  return passwordHash.startsWith("$argon2id$");
}
