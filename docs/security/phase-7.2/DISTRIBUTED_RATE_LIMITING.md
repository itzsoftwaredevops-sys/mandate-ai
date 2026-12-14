# MANDATE AI — Distributed Rate-Limiting Architecture (`F-13`)

**Local Single-Node Implementation:** Implemented and tested (`RateLimitStore` + bounded `InMemoryRateLimitStore` in `packages/core/src/rate-limit.ts`, singleton enforcement in `apps/web/src/lib/api-helpers.ts`).  
**Multi-Instance Shared Store (Redis/PostgreSQL):** Designed interface (`RateLimitStore`); external shared backend deferred to multi-node production deployment (no Redis/paid services installed in RC).

---

## 1. Current Single-Node Boundaries

- **Auth Endpoints (`enforceAuthRateLimit`):** `20 attempts/min/IP` per bucket (`login`, `register`), applied before `scrypt` password verification, returning `429 AUTH_RATE_LIMITED` with `Retry-After` header. Bounded to `10,000` buckets in memory.
- **Agent Gateway (`ActionGateway`):** Enforces per-agent `rateLimitPerMinute` (`429 AGENT_RATE_LIMITED` + audit event) via module singleton `getActionGateway()`.
- **Gemini & Arena:** Bounded per-organization windows via module singletons `getRiskAndExplanationService()` and `getArenaService()`.
- **Honest Limitation:** In-memory sliding windows are scoped to a single Node.js process and reset on process restart; they do **not** synchronize counters across horizontally scaled instances.

---

## 2. Production Multi-Instance Contract (`RateLimitStore`)

`packages/core/src/rate-limit.ts` defines:
```ts
export interface RateLimitStore {
  consume(key: string, maxRequests: number, windowMs: number, nowMs?: number): Promise<RateLimitResult>;
  reset(key?: string): Promise<void>;
}
```
Before multi-node production deployment, provide a Redis (`ZREMRANGEBYSCORE` + `ZADD` Lua script) or PostgreSQL sliding-window implementation of `RateLimitStore` and inject it into the auth, gateway, Arena, and Gemini limiters.
