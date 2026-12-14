# MANDATE AI — Performance Benchmark Report (`v1.0.0-rc.1`)

**Environment:** Local Windows x64 workstation, Node.js `v24.19.0`, PostgreSQL 19.0 (`localhost:5432`, `mandate_ai`).  
**Disclaimer:** Local single-node development benchmarks are **not** equivalent to multi-node production load testing.

## Measured Latencies (Actual Run)

| Benchmark | Dataset / Scope | Samples | p50 (ms) | p95 (ms) | Notes |
| --- | --- | ---: | ---: | ---: | --- |
| Deterministic Policy Engine (Small) | 6 rules | 100 | `0.15` | `0.73` | Pure CPU, zero I/O |
| Deterministic Policy Engine (Medium) | 50 rules | 100 | `0.54` | `2.41` | Pure CPU, zero I/O |
| Deterministic Policy Engine (Large) | 150 rules | 100 | `3.28` | `46.76` | Pure CPU, zero I/O |
| Ed25519 Checkpoint Signing | Node `crypto.sign` | 50 | `2.07` | `14.09` | Canonical JSON + Ed25519 |
| Audit Evidence Verification | 50-event chain + Ed25519 | 50 | `9.03` | `17.32` | Full hash + signature check |
| Agent Authentication (Live PG) | Salted `scrypt` + DB lookup | 5 | `85.24` | `98.17` | Intentional KDF cost |
| ActionGateway Execute (Live PG) | Policy + Risk + Sandbox + Audit | 10 | `28.85` | `216.36` | Full transactional path |
| Dashboard Overview (Live PG) | 17 parallel PG aggregates | 10 | `13.90` | `851.18` | Cold-pool spike on first call; warm ~14ms |

## Observations
- Zero N+1 queries in `DashboardService.getOverview()` (all 17 counts/queries run via `Promise.all` over tenant-indexed columns).
- `scrypt` verification intentionally dominates agent auth (~85ms); migrating `scryptSync` to async `crypto.scrypt` is recommended before high-concurrency production deployment.
