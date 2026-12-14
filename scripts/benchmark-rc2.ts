import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { PrismaClient } from "@prisma/client";
import { MandateClient } from "../packages/agent-sdk/src/index";
import {
  GENESIS_HASH,
  computeAuditEventHash,
  generateEd25519KeyPair,
  signEd25519Checkpoint,
  verifyAuditEvidenceBundle,
  type StoredAuditEvent,
  type StoredEd25519Checkpoint,
} from "@mandate/audit-engine";
import {
  ActionGateway,
  ApprovalService,
  DashboardService,
  IdentityService,
  PolicyService,
  PrismaIdentityStore,
  hashSecretAsync,
  verifySecretAsync,
} from "@mandate/core";
import { evaluatePolicies, type ActivePolicyCandidate } from "@mandate/policy-engine";
import type { PolicyDocument } from "@mandate/shared-types";

if (!process.env.DATABASE_URL) {
  const rootEnv = path.resolve(process.cwd(), ".env");
  if (existsSync(rootEnv) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnv);
  }
}

interface BenchmarkRow {
  name: string;
  dataset: string;
  warmup: number;
  samples: number;
  concurrency: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  opsPerSec: number;
  errors: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(2));
}

async function bench(
  name: string,
  dataset: string,
  warmup: number,
  samples: number,
  concurrency: number,
  fn: (i: number) => Promise<void> | void
): Promise<BenchmarkRow> {
  for (let i = 0; i < warmup; i += 1) {
    await fn(-1 - i);
  }
  const latencies: number[] = [];
  let errors = 0;
  const totalStart = performance.now();

  if (concurrency <= 1) {
    for (let i = 0; i < samples; i += 1) {
      const t0 = performance.now();
      try {
        await fn(i);
      } catch {
        errors += 1;
      }
      latencies.push(performance.now() - t0);
    }
  } else {
    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= samples) break;
        const t0 = performance.now();
        try {
          await fn(idx);
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - t0);
      }
    });
    await Promise.all(workers);
  }

  const totalSec = Math.max(0.001, (performance.now() - totalStart) / 1000);
  latencies.sort((a, b) => a - b);
  return {
    name,
    dataset,
    warmup,
    samples,
    concurrency,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    opsPerSec: Number((samples / totalSec).toFixed(1)),
    errors,
  };
}

function makePolicyCandidate(ruleCount: number): ActivePolicyCandidate {
  const rules: PolicyDocument["rules"] = [];
  for (let i = 0; i < ruleCount - 1; i += 1) {
    rules.push({
      id: `r-${i}`,
      name: `Rule ${i}`,
      effect: "ALLOW",
      priority: 100 + i,
      enabled: true,
      tools: [`other_tool_${i}`],
      conditions: [],
    });
  }
  rules.push({
    id: "r-match",
    name: "Match target",
    effect: "ALLOW",
    priority: 500,
    enabled: true,
    tools: ["search_documents"],
    conditions: [{ field: "parameters.query", operator: "exists", value: true }],
  });
  return {
    policyId: "pol-bench",
    policySlug: "pol-bench",
    policyStatus: "ACTIVE",
    versionId: "ver-bench",
    versionNumber: 1,
    versionStatus: "PUBLISHED",
    document: { version: "1.0", defaultEffect: "DENY", rules },
  };
}

function buildDisposableDbUrl(baseUrl: string, dbName: string): string {
  const u = new URL(baseUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
}

async function main() {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) {
    throw new Error("DATABASE_URL is required to run disposable PostgreSQL benchmarks");
  }

  const benchDbName = `mandate_ai_bench_rc2_${Date.now()}`;
  const adminUrl = buildDisposableDbUrl(baseUrl, "postgres");
  const benchUrl = buildDisposableDbUrl(baseUrl, benchDbName);

  const adminPrisma = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const results: BenchmarkRow[] = [];

  try {
    await adminPrisma.$executeRawUnsafe(`CREATE DATABASE "${benchDbName}"`);
    execSync("npx prisma migrate deploy --schema=packages/core/prisma/schema.prisma", {
      env: { ...process.env, DATABASE_URL: benchUrl },
      stdio: "pipe",
    });

    const prisma = new PrismaClient({ datasources: { db: { url: benchUrl } } });
    try {
      // 1 & 2. Deterministic Policy Engine (6 rules & 150 rules)
      const pol6 = [makePolicyCandidate(6)];
      const pol150 = [makePolicyCandidate(150)];
      const evalInput = {
        organizationId: "org-bench",
        agentId: "ag-bench",
        agentRoles: ["support"],
        toolSlug: "search_documents",
        action: "search",
        parameters: { query: "security policy" },
      };
      results.push(await bench("Policy Evaluation (Small)", "6 rules (CPU)", 20, 200, 1, () => {
        evaluatePolicies(pol6, evalInput);
      }));
      results.push(await bench("Policy Evaluation (Large)", "150 rules (CPU)", 20, 200, 1, () => {
        evaluatePolicies(pol150, evalInput);
      }));

      // 3 & 4. Ed25519 Signing & 50-Event Chain Verification
      const kp = generateEd25519KeyPair("bench-key-1");
      const chainEvents: StoredAuditEvent[] = [];
      let prevHash = GENESIS_HASH;
      for (let i = 1; i <= 50; i += 1) {
        const base = {
          organizationId: "org-bench",
          sequenceNumber: i,
          eventType: "ACTION_EXECUTED",
          actorType: "AGENT" as const,
          actorId: "ag-bench",
          entityType: "ActionRequest",
          entityId: `act-${i}`,
          summary: `Bench event ${i}`,
          payloadHash: null,
          previousHash: prevHash,
          createdAtIso: "2026-12-14T00:00:00.000Z",
        };
        const eventHash = computeAuditEventHash(base);
        chainEvents.push({ ...base, eventHash });
        prevHash = eventHash;
      }
      const cpInput = {
        organizationId: "org-bench",
        fromSequence: 1,
        upToSequence: 50,
        headHash: prevHash,
        createdAtIso: "2026-12-14T00:00:00.000Z",
        signingKeyId: kp.keyId,
        signatureAlgorithm: "Ed25519" as const,
      };
      const signedCheckpoint: StoredEd25519Checkpoint = {
        id: "cp-bench-1",
        ...cpInput,
        signature: signEd25519Checkpoint(cpInput, kp.privateKeyPem),
      };

      results.push(await bench("Ed25519 Checkpoint Signing", "50-event head", 10, 100, 1, () => {
        signEd25519Checkpoint(cpInput, kp.privateKeyPem);
      }));
      results.push(await bench("Audit Evidence Verification", "50-event chain + Ed25519", 10, 100, 1, () => {
        const res = verifyAuditEvidenceBundle({
          events: chainEvents,
          checkpoints: [signedCheckpoint],
          publicKeysByKeyId: { [kp.keyId]: kp.publicKeyPem },
        });
        if (!res.valid) throw new Error("Verification failed");
      }));

      // 5. Async scrypt password verification (concurrency=4)
      const pwHash = await hashSecretAsync("BenchPassword!2026");
      results.push(await bench("Async scrypt Verification", "concurrency=4", 2, 16, 4, async () => {
        const ok = await verifySecretAsync("BenchPassword!2026", pwHash);
        if (!ok) throw new Error("Hash mismatch");
      }));

      // Setup live PG fixtures in disposable DB
      const identity = new IdentityService(new PrismaIdentityStore(prisma), "bench-secret-32-chars-minimum-1234");
      const policySvc = new PolicyService(prisma);
      const approvalSvc = new ApprovalService(prisma);
      const dashboardSvc = new DashboardService(prisma);
      const gateway = new ActionGateway(prisma);

      const reg = await identity.registerUser({
        name: "Bench Owner",
        email: "bench@mandate.test",
        password: "BenchPassword!2026",
        organizationSlug: "bench-org",
      });
      const owner = await identity.resolveSession(reg.sessionToken);
      const agent = await identity.createAgent(owner, {
        name: "Bench Agent",
        slug: "bench-agent",
        roles: ["ops"],
        allowedToolSlugs: ["search_documents", "simulate_payment"],
        rateLimitPerMinute: 500,
        dailyQuota: 10000,
      });
      const cred = await identity.issueAgentCredential(owner, agent.id, { label: "b1" });
      const authedAgent = await identity.authenticateAgentToken(cred.rawToken);

      const pol = await policySvc.createPolicy(owner, {
        name: "Bench Policy",
        slug: "bench-pol",
        document: {
          version: "1.0",
          defaultEffect: "DENY",
          rules: [
            {
              id: "allow-search",
              name: "Allow search",
              effect: "ALLOW",
              priority: 100,
              enabled: true,
              tools: ["search_documents"],
              conditions: [],
            },
            {
              id: "approve-pay",
              name: "Approve pay",
              effect: "REQUIRE_APPROVAL",
              priority: 200,
              enabled: true,
              tools: ["simulate_payment"],
              conditions: [],
            },
          ],
        },
      });
      await policySvc.publishPolicy(owner, pol.policy.id, { versionId: pol.version.id });
      await policySvc.activatePolicy(owner, pol.policy.id, { versionId: pol.version.id });

      // 6. ActionGateway Execute (live disposable PG)
      results.push(await bench("ActionGateway Execute (Live PG)", "Policy+Risk+Sandbox+Audit", 3, 20, 1, async (i) => {
        await gateway.executeAction(authedAgent, {
          toolSlug: "search_documents",
          action: "search",
          input: { query: `bench-${i}` },
          idempotencyKey: `bench-exec-${i}`,
        });
      }));

      // 7. Approval Transition (live disposable PG)
      const approvalIds: string[] = [];
      for (let i = 0; i < 17; i += 1) {
        const req = await gateway.executeAction(authedAgent, {
          toolSlug: "simulate_payment",
          action: "transfer",
          input: { amount: 5000, currency: "USD", recipient: `bench-r-${i}` },
          idempotencyKey: `bench-app-${i}`,
        });
        approvalIds.push(req.approvalId!);
      }
      let appIdx = 0;
      results.push(await bench("Approval Transition (Live PG)", "PENDING -> APPROVED", 2, 15, 1, async () => {
        const id = approvalIds[appIdx]!;
        appIdx += 1;
        await approvalSvc.approveRequest(owner, id, { note: "bench-ok" });
      }));

      // 8. Dashboard Overview (live disposable PG)
      results.push(await bench("Dashboard Overview (Live PG)", "17 parallel PG aggregates", 3, 20, 1, async () => {
        await dashboardSvc.getOverview(owner);
      }));

      // 9. SDK Request Processing (local mock fetch)
      const sdkClient = new MandateClient({
        baseUrl: "http://localhost:3000",
        agentCredential: "mdt_ag_bench_token_placeholder_000000",
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              actionRequestId: "act-sdk-1",
              status: "EXECUTED",
              decision: "ALLOW",
              decisionReason: "Matched allow rule",
              policyId: "pol-1",
              policyVersionId: "ver-1",
              matchedRuleIds: ["r-1"],
              payloadHash: "a".repeat(64),
              idempotencyKey: "k-1",
              idempotentReplay: false,
              riskScore: 10,
              riskLevel: "LOW",
              executed: true,
              execution: {
                id: "ex-1",
                status: "SUCCEEDED",
                sandboxTool: "search_documents",
                durationMs: 2,
                output: { ok: true },
                errorCode: null,
                errorMessage: null,
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          ),
      });
      results.push(await bench("SDK Client Execute Processing", "Zod parse + typed envelope", 10, 100, 1, async (i) => {
        await sdkClient.execute({
          tool: "search_documents",
          input: { query: `sdk-${i}` },
          idempotencyKey: `sdk-bench-key-${i}`,
        });
      }));
    } finally {
      await prisma.$disconnect();
    }
  } finally {
    await adminPrisma.$executeRawUnsafe(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${benchDbName}' AND pid <> pg_backend_pid()`
    );
    await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${benchDbName}"`);
    await adminPrisma.$disconnect();
  }

  console.log(
    JSON.stringify(
      {
        environment: {
          node: process.version,
          platform: `${os.platform()} ${os.arch()}`,
          cpus: os.cpus().length,
          cpuModel: os.cpus()[0]?.model ?? "unknown",
          totalMemoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
          disposableDb: benchDbName,
        },
        results,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
