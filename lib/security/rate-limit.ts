// In-memory sliding-window rate limiter.
// shortcut: per-process memory only, replace with Redis/upstash-backed
// implementation (same interface) when running more than one app instance.

type WindowStore = Map<string, number[]>;

const globalStore = globalThis as unknown as { __rateLimitStore?: WindowStore };
const store: WindowStore = globalStore.__rateLimitStore ?? new Map();
globalStore.__rateLimitStore = store;

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  const windowStart = now - windowMs;
  const hits = (store.get(key) ?? []).filter((ts) => ts > windowStart);
  if (hits.length >= limit) {
    store.set(key, hits);
    const retryAfterMs = Math.max(0, hits[0]! + windowMs - now);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }
  hits.push(now);
  store.set(key, hits);
  return {
    allowed: true,
    remaining: limit - hits.length,
    retryAfterSeconds: 0,
  };
}

export function resetRateLimit(key: string): void {
  store.delete(key);
}

export function clearRateLimitStore(): void {
  store.clear();
}
