# MANDATE AI — Reproducible Performance Benchmark Report (`v1.0.0-rc.2`)

**Benchmark Script:** [scripts/benchmark-rc2.ts](scripts/benchmark-rc2.ts) (`npx tsx scripts/benchmark-rc2.ts`)  
**Date:** 2026-12-14  
**Environment:** Windows x64 (`win32 x64`), Intel Core i5-10210U @ 1.60 GHz (8 logical CPUs), 7.8 GB RAM, Node.js `v24.19.0`, PostgreSQL 19.0 (`localhost:5432`).  
**Database Isolation:** Executed against a freshly created disposable database (`mandate_ai_bench_rc2_1797231237370`) with all 6 Prisma migrations applied via `prisma migrate deploy` and dropped cleanly after completion. Existing `mandate_ai` records were untouched.  
**Disclaimer:** Local single-node development benchmarks are reproducible local measurements and **not** a substitute for multi-node production load testing.

---

## Measured Results (Warm-Up Excluded from Percentiles)

| Benchmark | Dataset / Scope | Warm-Up | Samples | Concurrency | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) | Errors |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Policy Evaluation (Small) | 6 rules (CPU) | 20 | 200 | 1 | `0.15` | `0.40` | `0.44` | `5,231.4` | `0` |
| Policy Evaluation (Large) | 150 rules (CPU) | 20 | 200 | 1 | `0.92` | `2.21` | `4.99` | `834.7` | `0` |
| Ed25519 Checkpoint Signing | 50-event head | 10 | 100 | 1 | `0.21` | `0.38` | `0.41` | `4,391.2` | `0` |
| Audit Evidence Verification | 50-event chain + Ed25519 | 10 | 100 | 1 | `0.77` | `1.12` | `1.34` | `1,186.7` | `0` |
| Async `scrypt` Verification | `verifySecretAsync` | 2 | 16 | 4 | `82.81` | `91.91` | `91.91` | `46.4` | `0` |
| ActionGateway Execute (Live PG) | Policy + Risk + Sandbox + Audit | 3 | 20 | 1 | `47.76` | `69.66` | `126.28` | `18.6` | `0` |
| Approval Transition (Live PG) | `PENDING -> APPROVED` | 2 | 15 | 1 | `22.01` | `40.64` | `40.64` | `43.2` | `0` |
| Dashboard Overview (Live PG) | 17 parallel PG aggregates | 3 | 20 | 1 | `13.36` | `24.20` | `32.11` | `69.6` | `0` |
| SDK Client Execute Processing | Zod 4 parse + typed envelope | 10 | 100 | 1 | `0.14` | `0.25` | `0.33` | `6,217.7` | `0` |

---

## Methodology & Key Observations

- Warm-up iterations were separated from measured samples, eliminating the cold connection-pool spike observed in `v1.0.0-rc.1` (`Dashboard Overview` p95 improved from `851 ms` cold to `24.20 ms` warm).
- Migrating `scryptSync` to async `crypto.scrypt` (`F-12`) preserves the full KDF security cost (~`82.81 ms` p50 per verification) while scaling throughput to `46.4 ops/s` at concurrency 4 without stalling the Node.js event loop.
- All 9 benchmarks completed with `0` errors (`0.0%` error rate).
