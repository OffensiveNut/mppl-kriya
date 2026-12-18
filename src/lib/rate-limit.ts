interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();

const DEFAULT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 15;

export function checkRateLimit(
  key: string,
  options?: { windowMs?: number; maxAttempts?: number }
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  if (process.env.KRIYAEKSPOR_DISABLE_RATE_LIMIT === "1") {
    return { allowed: true, remaining: DEFAULT_MAX_ATTEMPTS, retryAfterSeconds: 0 };
  }

  const windowMs = options?.windowMs ?? DEFAULT_WINDOW_MS;
  const maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const now = Date.now();
  const cutoff = now - windowMs;

  const existing = buckets.get(key);
  const recent = existing
    ? existing.timestamps.filter((ts) => ts > cutoff)
    : [];

  if (recent.length >= maxAttempts) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, { timestamps: recent });
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - recent.length),
    retryAfterSeconds: 0,
  };
}

export function recordFailedAttempt(key: string, windowMs = DEFAULT_WINDOW_MS): void {
  if (process.env.KRIYAEKSPOR_DISABLE_RATE_LIMIT === "1") return;
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = buckets.get(key);
  const recent = existing
    ? existing.timestamps.filter((ts) => ts > cutoff)
    : [];
  recent.push(now);
  buckets.set(key, { timestamps: recent });
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}

export function clearAllRateLimits(): void {
  buckets.clear();
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "local";
}
