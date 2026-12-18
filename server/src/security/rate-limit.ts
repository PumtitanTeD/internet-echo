/**
 * Small in-memory fixed-window rate limiter. Resets on restart, which is
 * acceptable for a single-instance localhost MVP.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  hit(
    key: string,
    limit: number,
    windowMs: number,
    nowMs = Date.now(),
  ): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= nowMs) {
      const resetAt = nowMs + windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      this.cleanup(nowMs);
      return { allowed: true, retryAfterSeconds: 0, remaining: limit - 1 };
    }
    if (existing.count >= limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
        remaining: 0,
      };
    }
    existing.count += 1;
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, limit - existing.count),
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  /** Check a bucket without consuming a slot. */
  peek(
    key: string,
    limit: number,
    nowMs = Date.now(),
  ): { blocked: boolean; retryAfterSeconds: number } {
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= nowMs) {
      return { blocked: false, retryAfterSeconds: 0 };
    }
    if (existing.count >= limit) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  private cleanup(nowMs: number): void {
    if (this.buckets.size < 500) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= nowMs) this.buckets.delete(key);
    }
  }
}

export interface RateLimiters {
  login: RateLimiter;
  register: RateLimiter;
  report: RateLimiter;
  api: RateLimiter;
}

export function createRateLimiters(): RateLimiters {
  return {
    login: new RateLimiter(),
    register: new RateLimiter(),
    report: new RateLimiter(),
    api: new RateLimiter(),
  };
}
