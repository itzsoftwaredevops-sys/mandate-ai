# MANDATE AI

**The Trust & Control Plane for Autonomous AI Agents.**  
*Every AI action must earn permission.*

## Overview

MANDATE AI is a modular monolith governance platform that authenticates AI agents, evaluates proposed tool actions against typed deterministic policies, computes transparent risk scores, enforces human-in-the-loop approvals bound to canonical payload hashes, executes only authorized sandbox tools, and records tamper-evident hash-chained audit trails.

## Architecture

- `apps/web` — Next.js App Router UI and versioned `/api/v1` control-plane endpoints
- `packages/shared-types` — Zod schemas, canonical JSON serialization, domain contracts
- `packages/core` — Prisma PostgreSQL schema, database access, crypto utilities, tenant scoping
- `packages/policy-engine` — Typed constrained JSON policy DSL and deterministic evaluator
- `packages/risk-engine` — Configurable weighted risk scoring engine (0–100)
- `packages/audit-engine` — Append-only SHA-256 hash chain and HMAC-signed checkpoint verification
- `packages/agent-sdk` — Typed TypeScript SDK for agents (`execute()` only, no bypass)
- `packages/test-fixtures` — Deterministic fixtures for tests and MANDATE Arena scenarios

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Getting Started

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` and secrets.
2. Start PostgreSQL (e.g., `docker compose up -d` or a local PostgreSQL 16 instance).
3. Install dependencies:
   ```bash
   npm install
   ```
4. Generate Prisma client and run migrations:
   ```bash
   npm run db:generate
   npm run db:migrate
   ```
5. Run checks:
   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run build
   ```
6. Start the development server:
   ```bash
   npm run dev
   ```
