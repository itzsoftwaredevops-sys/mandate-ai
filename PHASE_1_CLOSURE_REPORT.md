# MANDATE AI — Phase 1 Closure Report

**Phase:** Phase 1 — Identity, Tenancy, RBAC, Agent Registry & Revocable Credentials  
**Date:** 2026-12-14  
**Release Classification:** **A. VERIFIED** — All required Phase 1 implementation, PostgreSQL migration, seed verification, automated unit/integration tests, security review & hardening, typecheck, lint, and production build checks passed.

---

## 1. Implementation Summary

- **Human Authentication (`@mandate/core`, `apps/web`):**
  - Registration (`POST /api/v1/auth/register`), login (`POST /api/v1/auth/login`), logout (`POST /api/v1/auth/logout`), and session introspection (`GET /api/v1/auth/me`).
  - Salted `scrypt` password hashing with `timingSafeEqual` verification and dummy-hash equalization on missing email lookups.
  - Stateless `v1` HMAC-SHA256 signed `HttpOnly`, `SameSite=Lax` session cookies with expiry and live DB re-validation of user active status and organization membership on every request.
  - Atomic Prisma `$transaction` bootstrap for user + organization + initial `OWNER` membership creation.
- **Organization, Membership & Server-Side RBAC:**
  - Organization listing/creation (`/api/v1/organizations`) and membership management (`/api/v1/organizations/[orgId]/members`, `PATCH .../members/[memberId]`).
  - Role hierarchy (`OWNER`, `ADMIN`, `APPROVER`, `ANALYST`, `VIEWER`) enforced server-side via `assertPermission` and `assertCanManageRole`.
  - Privilege escalation blocked (`ADMIN` cannot assign or modify `OWNER`; non-admins cannot manage members/agents/credentials) and last-`OWNER` demotion protected.
- **Agent Registry & Revocable Credentials:**
  - Tenant-scoped agent CRUD and lifecycle (`ACTIVE`, `SUSPENDED`, `REVOKED`) via `/api/v1/agents` and `/api/v1/agents/[agentId]`.
  - Credential issuance (`POST .../credentials`), listing (`GET .../credentials`), revocation (`POST .../revoke`), atomic Prisma `$transaction` rotation (`POST .../rotate`), and agent identity verification (`GET /api/v1/agents/whoami`).
  - Raw tokens (`mdt_ag_*`) are returned once on issuance/rotation, never stored in plaintext, and verified via salted `scrypt` hash before status/expiry checks.
- **Cross-Cutting HTTP Security:**
  - Same-origin CSRF `Origin` validation for cookie-authenticated mutating requests (`assertSameOriginForCookieAuth`).
  - Safe `ApiError` responses with zero secret or stack-trace leakage.

---

## 2. PostgreSQL Migration Evidence

- **Engine:** PostgreSQL 19.0 (`localhost:5432`, database `mandate_ai`)
- **Migration:** `packages/core/prisma/migrations/20261214000000_init/migration.sql` (UTF-8 without BOM)
- **Commands Executed:**
  - `npm run db:validate` — **PASSED** (`The schema at packages\core\prisma\schema.prisma is valid`)
  - `npm run db:migrate` — **PASSED** (`Applying migration 20261214000000_init`, `Your database is now in sync with your schema.`)
  - `npx prisma migrate status --schema=packages/core/prisma/schema.prisma` — **PASSED** (`1 migration found in prisma/migrations`, `Database schema is up to date!`)

---

## 3. Seed Verification (Live PostgreSQL Query)

Executed `npm run db:seed` (`Seed complete for organization 'acme-ai-ops'.`) and queried PostgreSQL directly via `PrismaClient`:

| Entity | Verified Count | Verified Details |
| --- | --- | --- |
| Organization | 1 | `acme-ai-ops` ("Acme AI Operations") |
| Memberships / Users | 5 | `owner@mandate.dev` (`OWNER`), `admin@mandate.dev` (`ADMIN`), `approver@mandate.dev` (`APPROVER`), `analyst@mandate.dev` (`ANALYST`), `viewer@mandate.dev` (`VIEWER`) — all `isActive: true`, all passwords stored as `scrypt$` hashes |
| Sandbox Tools | 5 | `finance.get_invoice_status`, `payments.transfer`, `db.delete_records`, `crm.export_customers`, `data.transfer_external` — all `isSandboxOnly: true`, `isEnabled: true` |
| Policies / Versions | 1 / 1 | `default-guardrails`, version `1` (`isActive: true`, `documentHash: 1cc485d6d4b5cded0bcf11ee1a317f819bf944ac2049d88147b1ee52899e1310`) |
| Agents | 3 | `finance-ops-agent`, `ops-cleanup-agent`, `support-triage-agent` — all `ACTIVE` |
| Agent Credentials | 3 | 1 active credential per agent (`mdt_ag_*` prefix), all stored as `scrypt$` hashes, `revoked: false` |

---

## 4. Automated Test & Build Results

All mandatory verification commands executed and passed:

| Command | Result | Details |
| --- | --- | --- |
| `npm run db:validate` | **PASSED** | Schema valid against `.env` |
| `npm run test` | **PASSED** | **10 test files, 22/22 tests passed** (including live PostgreSQL integration test `packages/core/src/identity-prisma.integration.test.ts`, CSRF origin tests `apps/web/src/lib/api-helpers.test.ts`, session, RBAC, crypto, canonical, policy, risk, audit) |
| `npm run typecheck` | **PASSED** | All 8 workspace packages passed `tsc --noEmit` |
| `npm run lint` | **PASSED** | `✔ No ESLint warnings or errors` |
| `npm run build` | **PASSED** | Next.js 15.5.29 production build compiled all 14 `/api/v1` endpoints |

---

## 5. Independent Security Review Findings

Reviewed across authentication/session security, CSRF protection, registration bootstrap, tenant isolation, transaction integrity, and credential handling:

### Resolved During Phase 1 Review
1. **Credential Status Oracle (Resolved):** Reordered `authenticateAgentToken()` to verify the `scrypt` secret hash *before* checking `revokedAt` or `expiresAt`, preventing unauthenticated callers from probing credential status via `keyPrefix`.
2. **CSRF Origin Protection on Cookie Mutations (Resolved):** Added `assertSameOriginForCookieAuth()` in `apps/web/src/lib/api-helpers.ts` for cookie-authenticated `POST`/`PUT`/`PATCH`/`DELETE` requests, rejecting cross-origin `Origin` headers with `403 CSRF_ORIGIN_MISMATCH` (covered by unit tests).
3. **Registration & Org Bootstrap Atomicity (Resolved):** Wrapped `createUserWithOrganization()` and `createOrganizationWithOwner()` in `prisma.$transaction` so partial failures cannot leave orphaned users or organizations.
4. **Login Timing Side-Channel (Resolved):** Added dummy `scrypt` verification when a login email does not exist to equalize response timing against existing accounts.
5. **Malformed JSON on Credential Rotation (Resolved):** Switched `POST /api/v1/agents/[agentId]/credentials/[credentialId]/rotate` to use `parseJsonBody()` so malformed JSON returns `400 INVALID_JSON` instead of `500`.

### Verified Clean
- **Tenant Isolation:** Every `PrismaIdentityStore` query and mutation scopes explicitly by `organizationId` derived from the verified server-side session or credential. Verified by both in-memory and live PostgreSQL cross-tenant tests.
- **Secret Hygiene:** `.env` is gitignored and untracked; no raw tokens or password hashes are leaked in API responses or logs.

---

## 6. Git History & Working-Tree Status

- Phase 0 commit: `b581d6c` (`chore: initialize Phase 0 monorepo foundation, Prisma schema, and core engines`)
- Phase 1 implementation commit: `e705d9b` (`feat: implement Phase 1 identity, tenancy, RBAC, agent registry, and revocable credentials`)
- Phase 1 DB/env & live Postgres integration test commit: `faed67f` (`fix: load root env for Prisma scripts, strip migration BOM, and add live Postgres integration test`)
- Phase 1 security hardening & closure commit: recorded upon completion of this closure step on `main` (see final commit hash in closure response).

---

## 7. Remaining Limitations (Planned for Later Phases)

- **Stateless Session Logout:** `POST /api/v1/auth/logout` clears the `HttpOnly` cookie, while stateless HMAC tokens remain cryptographically valid until their 12-hour TTL expires if extracted prior to logout. Server-side session revocation (`tokenVersion` or session table) is deferred to Phase 7 hardening.
- **Auth Endpoint Rate Limiting:** Per-IP / per-account rate limiting on `/api/v1/auth/login` and `/api/v1/auth/register` is deferred to Phase 3/7 alongside the gateway rate limiter.
- **Browser E2E & HTTP-Layer Route Tests:** Full Next.js HTTP/Playwright E2E tests are scheduled for Phases 6–7 once the UI and Arena pages are built.
