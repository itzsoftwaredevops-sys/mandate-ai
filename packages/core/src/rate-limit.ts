/**
 * Provider-neutral rate-limiting interface (F-13).
 *
 * Production multi-instance deployments should implement this interface using
 * a shared backend (e.g., Redis sliding window or PostgreSQL advisory counter).
 * The default InMemoryRateLimitStore is bounded in memory and intended strictly
 * for single-node local / RC execution.
 */
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitStore {
  consume(key: string, maxRequests: number, windowMs: number, nowMs?: number): Promise<RateLimitResult>;
  reset(key?: string): Promise<void>;
}

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly maxBuckets = 10_000) {}

  async consume(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): Promise<RateLimitResult> {
    const cutoff = nowMs - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= maxRequests) {
      this.buckets.set(key, timestamps);
      const oldest = timestamps[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    if (!this.buckets.has(key) && this.buckets.size >= this.maxBuckets) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey !== undefined) {
        this.buckets.delete(firstKey);
      }
    }

    timestamps.push(nowMs);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - timestamps.length),
      retryAfterSeconds: 0,
    };
  }

  async reset(key?: string): Promise<void> {
    if (key === undefined) {
      this.buckets.clear();
      return;
    }
    this.buckets.delete(key);
  }
}
