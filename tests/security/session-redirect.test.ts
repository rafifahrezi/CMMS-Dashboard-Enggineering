import "dotenv/config";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

import { prisma } from "../../lib/prisma";
import { authConfig } from "../../lib/auth/config";
import { hashPassword } from "../../lib/auth/password";
import { createSession } from "../../lib/auth/session";
import { generateToken, hashIdentifier, hashToken } from "../../lib/auth/tokens";

const PASSWORD = "KudaTerbang!2026";
const tag = `s${Date.now()}${Math.random().toString(36).slice(2, 7)}`;

let base = "";
let port = 0;
let server: ChildProcess | null = null;
let serverOutput = "";
const userIds: number[] = [];
const identifierHashes = new Set<string>();
let tech: { id: number; email: string; username: string; password: string };

type Hop = {
  url: string;
  status: number;
  location: string | null;
  setCookies: string[];
  body?: string;
};

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const selected = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(selected));
    });
  });
}

async function makeUser(suffix: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "TECHNICIAN" } });
  const email = `${tag}.${suffix}@example.test`;
  const username = `${tag}.${suffix}`;
  identifierHashes.add(hashIdentifier(email));
  identifierHashes.add(hashIdentifier(username));
  const user = await prisma.user.create({
    data: {
      employeeCode: `E2E-${tag}-${suffix}`.toUpperCase(),
      name: `Fixture ${suffix}`,
      email,
      username,
      roleId: role.id,
      credential: {
        create: { passwordHash: await hashPassword(PASSWORD) },
      },
    },
  });
  userIds.push(user.id);
  return { ...user, email, username, password: PASSWORD };
}

function cookieFor(token: string): string {
  return `${authConfig.cookieName}=${token}`;
}

function cookieValue(setCookie: string): string {
  return setCookie.split(";")[0]!;
}

function isClearingCookie(setCookies: string[]): boolean {
  return setCookies.some(
    (value) =>
      value.startsWith(`${authConfig.cookieName}=;`) &&
      value.toLowerCase().includes("max-age=0"),
  );
}

async function follow(
  target: string,
  cookie: string | null,
  max = 5,
): Promise<{ hops: Hop[]; final: Hop }> {
  let current = new URL(target, base);
  const hops: Hop[] = [];
  let redirects = 0;

  for (;;) {
    const response = await fetch(current, {
      redirect: "manual",
      headers: cookie ? { cookie } : {},
    });
    const setCookies =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : (() => {
            const raw = response.headers.get("set-cookie");
            return raw ? [raw] : [];
          })();
    const location = response.headers.get("location");
    const hop: Hop = {
      url: `${current.pathname}${current.search}`,
      status: response.status,
      location,
      setCookies,
    };

    if (response.status >= 300 && response.status < 400 && location) {
      hops.push(hop);
      redirects += 1;
      if (redirects > max) {
        const chain = [...hops, hop]
          .map((item) => `${item.url} -> ${item.status}`)
          .join(" | ");
        throw new Error(`Redirect chain exceeded ${max}: ${chain}`);
      }
      current = new URL(location, current);
      continue;
    }

    hop.body = await response.text();
    hops.push(hop);
    return { hops, final: hop };
  }
}

async function httpLogin(
  identifier: string,
  password: string,
  cookie?: string,
): Promise<{ status: number; cookie: string | null; setCookies: string[] }> {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      origin: base,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ identifier, password }),
  });
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : (() => {
          const raw = response.headers.get("set-cookie");
          return raw ? [raw] : [];
        })();
  const sessionCookie = setCookies.find((value) =>
    value.startsWith(`${authConfig.cookieName}=`),
  );
  await response.text();
  return {
    status: response.status,
    cookie: sessionCookie ? cookieValue(sessionCookie) : null,
    setCookies,
  };
}

async function newSession(
  userId: number,
  options: { mfaVerified?: boolean } = {},
) {
  return createSession({
    userId,
    rememberMe: false,
    mfaVerified: options.mfaVerified ?? true,
  });
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server && server.exitCode !== null) {
      throw new Error(`Next dev exited early:\n${serverOutput.slice(-4000)}`);
    }
    try {
      const response = await fetch(`${base}/login`, { redirect: "manual" });
      if (response.status === 200) return;
      await response.text();
    } catch {
      // server not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Next dev did not become ready:\n${serverOutput.slice(-4000)}`);
}

before(async () => {
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  server = spawn(
    process.execPath,
    [nextBin, "dev", "--port", String(port), "--hostname", "127.0.0.1"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "development",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  server.stdout?.on("data", (chunk: Buffer) => {
    serverOutput += chunk.toString();
  });
  server.stderr?.on("data", (chunk: Buffer) => {
    serverOutput += chunk.toString();
  });

  await waitForServer();
  tech = await makeUser("session-tech");
});

after(async () => {
  if (userIds.length > 0) {
    const rawTokens = await prisma.session.findMany({
      where: { userId: { in: userIds } },
      select: { tokenHash: true },
    });
    await prisma.auditLog.deleteMany({
      where: { actorUserId: { in: userIds } },
    });
    await prisma.securityEvent.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.loginAttempt.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          ...(identifierHashes.size > 0
            ? [{ identifierHash: { in: [...identifierHashes] } }]
            : []),
        ],
      },
    });
    await prisma.session.deleteMany({
      where: { tokenHash: { in: rawTokens.map((row) => row.tokenHash) } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  if (server?.pid) {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      server.kill("SIGTERM");
    }
  }
  await prisma.$disconnect();
});

test("SESSION-01: expired idle session on / ends at /login 200 within 3 hops", async () => {
  const session = await newSession(tech.id);
  await prisma.session.update({
    where: { id: session.sessionId },
    data: { idleExpiresAt: new Date(Date.now() - 60_000) },
  });

  const chain = await follow("/", cookieFor(session.token));
  assert.equal(chain.final.url.startsWith("/login"), true);
  assert.equal(chain.final.status, 200);
  assert.ok(chain.hops.length <= 4, "at most 3 redirects then 200");
  assert.equal(chain.hops.filter((hop) => hop.status >= 300 && hop.status < 400).length <= 3, true);
  assert.equal(new URL(chain.final.url, base).searchParams.get("reason"), "expired");
});

test("SESSION-02: absolute expiry, revocation, and garbage cookie clear cookie at expired hop", async () => {
  const absolute = await newSession(tech.id);
  await prisma.session.update({
    where: { id: absolute.sessionId },
    data: {
      expiresAt: new Date(Date.now() - 60_000),
      idleExpiresAt: new Date(Date.now() + 60_000),
    },
  });
  const revoked = await newSession(tech.id);
  await prisma.session.update({
    where: { id: revoked.sessionId },
    data: { revokedAt: new Date() },
  });
  const garbage = cookieFor(generateToken(16));

  for (const [label, cookie] of [
    ["absolute", cookieFor(absolute.token)],
    ["revoked", cookieFor(revoked.token)],
    ["garbage", garbage],
  ] as const) {
    const chain = await follow("/", cookie);
    assert.equal(chain.final.url.startsWith("/login"), true, label);
    assert.equal(chain.final.status, 200, label);
    assert.ok(chain.hops.length <= 4, `${label}: at most 3 redirects`);
    const expiredHop = chain.hops.find(
      (hop) => new URL(hop.url, base).pathname === "/api/auth/expired",
    );
    assert.ok(expiredHop, `${label}: expired hop present`);
    assert.equal(expiredHop.status, 307, label);
    assert.equal(isClearingCookie(expiredHop.setCookies), true, label);
  }
});

test("SESSION-03: pending MFA cookie sees /login 200 and / clears then lands on /login", async () => {
  const pending = await newSession(tech.id, { mfaVerified: false });
  const loginPage = await follow("/login", cookieFor(pending.token));
  assert.equal(loginPage.hops.length, 1);
  assert.equal(loginPage.final.status, 200);

  const chain = await follow("/", cookieFor(pending.token));
  assert.equal(chain.final.url.startsWith("/login"), true);
  assert.equal(chain.final.status, 200);
  assert.ok(chain.hops.length <= 4);
  const expiredHop = chain.hops.find(
    (hop) => new URL(hop.url, base).pathname === "/api/auth/expired",
  );
  assert.ok(expiredHop);
  assert.equal(isClearingCookie(expiredHop.setCookies), true);
});

test("SESSION-04: valid session redirects /login to / or safe next, and / stays 200", async () => {
  const session = await newSession(tech.id);
  const cookie = cookieFor(session.token);

  const login = await follow("/login", cookie);
  assert.equal(login.hops[0]!.status, 307);
  assert.equal(new URL(login.final.url, base).pathname, "/");
  assert.equal(login.final.status, 200);

  const home = await follow("/", cookie);
  assert.equal(home.hops.length, 1);
  assert.equal(home.final.status, 200);

  const next = await follow("/login?next=%2Fwork-order", cookie);
  assert.equal(next.hops[0]!.status, 307);
  const finalUrl = new URL(next.final.url, base);
  assert.equal(finalUrl.pathname, "/work-order");
});

test("SESSION-05: valid session ignores hostile or looping next values", async () => {
  const session = await newSession(tech.id);
  const cookie = cookieFor(session.token);
  for (const next of ["//evil.com", "https://evil.com", "/\\evil", "/login"]) {
    const target = `/login?next=${encodeURIComponent(next)}`;
    const chain = await follow(target, cookie);
    assert.equal(chain.hops[0]!.status, 307, next);
    const location = chain.hops[0]!.location ?? "";
    assert.equal(location.includes("evil.com"), false, next);
    const finalUrl = new URL(chain.final.url, base);
    assert.equal(finalUrl.pathname, "/", next);
  }
});

test("SESSION-06: missing cookie carries next through login flow", async () => {
  const original = "/work-order/12?x=1";
  const first = await follow(original, null);
  assert.equal(first.hops[0]!.status, 307);
  const location = new URL(first.hops[0]!.location ?? "", base);
  assert.equal(location.pathname, "/login");
  assert.equal(location.searchParams.get("next"), original);
  assert.equal(first.final.status, 200);

  const login = await httpLogin(tech.email, PASSWORD);
  assert.equal(login.status, 200);
  assert.ok(login.cookie);

  const landing = await follow(original, login.cookie);
  const landingUrl = new URL(landing.final.url, base);
  assert.equal(landingUrl.pathname, "/work-order/12");
  assert.equal(landingUrl.search, "?x=1");
  assert.equal(landing.final.url.startsWith("/login"), false);
});

test("SESSION-07: expired session at /work-order/12 preserves next and returns after login", async () => {
  const session = await newSession(tech.id);
  await prisma.session.update({
    where: { id: session.sessionId },
    data: { idleExpiresAt: new Date(Date.now() - 60_000) },
  });

  const chain = await follow("/work-order/12", cookieFor(session.token));
  assert.equal(chain.final.status, 200);
  const finalUrl = new URL(chain.final.url, base);
  assert.equal(finalUrl.pathname, "/login");
  assert.equal(finalUrl.searchParams.get("reason"), "expired");
  assert.equal(finalUrl.searchParams.get("next"), "/work-order/12");
  assert.ok(chain.hops.length <= 4);

  const login = await httpLogin(tech.username, PASSWORD);
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  const landing = await follow("/work-order/12", login.cookie);
  assert.equal(new URL(landing.final.url, base).pathname, "/work-order/12");
  assert.equal(landing.final.url.startsWith("/login"), false);
});

test("SESSION-08: /api/auth/expired never clears a valid session", async () => {
  const session = await newSession(tech.id);
  const cookie = cookieFor(session.token);

  const noNext = await follow("/api/auth/expired", cookie);
  assert.equal(noNext.hops[0]!.status, 307);
  assert.equal(new URL(noNext.hops[0]!.location ?? "", base).pathname, "/");
  assert.equal(isClearingCookie(noNext.hops[0]!.setCookies), false);

  const withNext = await follow(
    "/api/auth/expired?next=%2Fwork-order",
    cookie,
  );
  assert.equal(withNext.hops[0]!.status, 307);
  assert.equal(
    new URL(withNext.hops[0]!.location ?? "", base).pathname,
    "/work-order",
  );
  assert.equal(isClearingCookie(withNext.hops[0]!.setCookies), false);

  const stillValid = await prisma.session.findUnique({
    where: { id: session.sessionId },
  });
  assert.ok(stillValid);
  assert.equal(stillValid.revokedAt, null);
});

test("SESSION-09: API with expired cookie returns 401 JSON without redirect", async () => {
  const session = await newSession(tech.id);
  await prisma.session.update({
    where: { id: session.sessionId },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  const response = await fetch(`${base}/api/auth/me`, {
    redirect: "manual",
    headers: { cookie: cookieFor(session.token) },
  });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("location"), null);
  assert.ok(response.headers.get("content-type")?.includes("application/json"));
  const body = (await response.json()) as { error?: string };
  assert.equal(body.error, "UNAUTHENTICATED");
});

test("SESSION-10: insufficient permission renders access denied, never /login redirect", async () => {
  const session = await newSession(tech.id);
  const cookie = cookieFor(session.token);
  const page = await follow("/assets/labels", cookie);
  assert.equal(page.hops.length, 1);
  assert.equal(page.final.status, 200);
  assert.equal(page.final.url.startsWith("/login"), false);
  assert.ok(page.final.body?.includes("Akses ditolak"));

  const api = await fetch(`${base}/api/users`, {
    redirect: "manual",
    headers: { cookie },
  });
  assert.equal(api.status, 403);
  assert.equal(api.headers.get("location"), null);
  await api.text();
});

test("SESSION-11: re-login deletes the old pending MFA session row", async () => {
  const pending = await newSession(tech.id, { mfaVerified: false });
  const login = await httpLogin(tech.email, PASSWORD, cookieFor(pending.token));
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  assert.notEqual(login.cookie, cookieFor(pending.token));

  const oldRow = await prisma.session.findUnique({
    where: { id: pending.sessionId },
  });
  assert.equal(oldRow, null);
  const newRow = await prisma.session.findUnique({
    where: { tokenHash: hashToken(login.cookie!.split("=").slice(1).join("=")) },
  });
  assert.ok(newRow);
});

test("SESSION-12: guards and auth context never write cookies; proxy has no cookie-based /login redirect", () => {
  const pageGuard = readFileSync(
    path.join(process.cwd(), "lib", "auth", "page-guard.ts"),
    "utf8",
  );
  const context = readFileSync(
    path.join(process.cwd(), "lib", "auth", "context.ts"),
    "utf8",
  );
  const proxySource = readFileSync(path.join(process.cwd(), "proxy.ts"), "utf8");

  for (const [name, source] of [
    ["page-guard.ts", pageGuard],
    ["context.ts", context],
  ] as const) {
    assert.equal(/(cookies\(\)|store)\.set\s*\(/.test(source), false, name);
    assert.equal(/(cookies\(\)|store)\.delete\s*\(/.test(source), false, name);
    assert.equal(/clearSessionCookie/.test(source), false, name);
  }
  assert.equal(proxySource.includes('pathname === "/login"'), false);
  assert.equal(/permanent:\s*true/.test(proxySource), false);
});
