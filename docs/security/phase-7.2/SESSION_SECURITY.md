# MANDATE AI — Phase 7.2 Session Security Architecture (`F-11`)

**Status:** Implemented and tested (live PostgreSQL integration + browser E2E).  
**Migration:** `20261214074500_phase7_2_revocable_sessions` (`user_sessions` table, additive).

---

## 1. Design Overview

Phase 7.2 replaces stateless `v1` HMAC session tokens with **database-backed revocable `v2` sessions**:

1. **Token Generation (`packages/core/src/session.ts`):**
   - `createSessionToken()` generates a 128-bit CSPRNG `jti` (`randomBytes(16).toString("hex")`) alongside `sub` (userId), `orgId` (organizationId), `iat`, and `exp` (12-hour TTL), signed with HMAC-SHA256 (`v2.<payload>.<sig>`).
   - `hashSessionToken()` computes the SHA-256 hex digest of the full token. **Raw session tokens are never persisted in PostgreSQL.**
2. **Persistence (`user_sessions` table):**
   - `registerUser()` and `loginUser()` create a `UserSession` row storing `(userId, organizationId, tokenHash, expiresAt, revokedAt=null)`.
   - Indexed on unique `token_hash`, `(user_id, revoked_at)`, and `(organization_id, expires_at)`.
3. **Validation (`IdentityService.resolveSession`):**
   - Verifies HMAC-SHA256 signature (`timingSafeEqual`), `v2` prefix, `jti` presence, and `exp` timestamp.
   - Queries `findSessionByTokenHash(hashSessionToken(token))`.
   - Rejects with `401 SESSION_REVOKED` if missing, `revokedAt !== null`, or `userId`/`organizationId` mismatch.
   - Enforces server-side `expiresAt <= nowMs` (`401 SESSION_EXPIRED`).
   - Re-verifies `user.isActive` and live `Membership` row so account disablement, membership removal, and role changes take effect immediately.
   - Fails closed if the database is unavailable.
4. **Revocation (`POST /api/v1/auth/logout`):**
   - Enforces same-origin CSRF protection for cookie-authenticated calls.
   - Calls `IdentityService.logoutSession(token)` to set `revokedAt = now()` on the matching `user_sessions` row.
   - Clears the `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookie and returns `Cache-Control: no-store`.
   - **Concurrent Sessions:** Each login generates a unique `jti` and `user_sessions` row, so logging out of Session A revokes only Session A without disrupting Session B.
5. **Legacy Token Migration:**
   - Legacy stateless `v1.*` tokens are explicitly rejected with `401 LEGACY_SESSION_INVALIDATED`, requiring users to sign in again under the revocable `v2` session model.
