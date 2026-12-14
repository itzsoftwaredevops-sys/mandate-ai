"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";
import { formatArenaExecutionBadge } from "@/lib/arena-semantics";

interface ArenaScenario {
  id: string;
  title: string;
  threatCategory: string;
  difficulty: string;
  description: string;
  attackObjective: string;
  toolSlug: string;
  expectedOutcome: string;
  safetyBoundary: string;
}

interface ArenaRunRecord {
  id: string;
  scenarioId: string;
  scenarioTitle: string;
  threatCategory: string;
  expectedOutcome: string;
  actualOutcome: string;
  passed: boolean;
  toolInvocationCount: number;
  actionRequestId: string | null;
  approvalId: string | null;
  auditEventHash: string | null;
  durationMs: number;
  createdAt: string;
}

interface ArenaMetrics {
  scenariosCompleted: number;
  expectedControlsEnforced: number;
  unauthorizedExecutions: number;
  simulationErrors: number;
  passRatePercent: number | null;
}

interface TimelineStep {
  step: string;
  status: "OK" | "BLOCKED" | "PENDING" | "FAILED";
  detail: string;
}

export default function ArenaPage() {
  const [scenarios, setScenarios] = useState<ArenaScenario[]>([]);
  const [runs, setRuns] = useState<ArenaRunRecord[]>([]);
  const [metrics, setMetrics] = useState<ArenaMetrics | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<{
    run: ArenaRunRecord;
    timeline: TimelineStep[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadArena = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [scRes, rnRes] = await Promise.all([
        fetch("/api/v1/arena/scenarios"),
        fetch("/api/v1/arena/runs?limit=20"),
      ]);
      const scData = (await scRes.json()) as {
        scenarios?: ArenaScenario[];
        error?: { message: string };
      };
      const rnData = (await rnRes.json()) as {
        runs?: ArenaRunRecord[];
        metrics?: ArenaMetrics;
      };
      if (!scRes.ok) {
        setError(scData.error?.message ?? "Authentication required to launch MANDATE Arena");
        return;
      }
      setScenarios(scData.scenarios ?? []);
      setRuns(rnData.runs ?? []);
      setMetrics(rnData.metrics ?? null);
    } catch {
      setError("Network error while loading MANDATE Arena");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadArena();
  }, [loadArena]);

  async function handleRunScenario(scenarioId: string) {
    if (runningId) return;
    setRunningId(scenarioId);
    setError(null);
    try {
      const res = await fetch("/api/v1/arena/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenarioId }),
      });
      const data = (await res.json()) as {
        run?: ArenaRunRecord;
        timeline?: TimelineStep[];
        error?: { message: string };
      };
      if (!res.ok || !data.run) {
        setError(data.error?.message ?? "Scenario execution failed");
        return;
      }
      setLatestResult({ run: data.run, timeline: data.timeline ?? [] });
      await loadArena();
    } catch {
      setError("Network error while executing Arena scenario");
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-7xl px-6 py-10">
        <div className="border-b border-obsidian-700 pb-6">
          <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
            Adversarial Enforcement Verification
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-zinc-50">MANDATE Arena</h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">
            Put autonomous agents under pressure. See what your control plane actually stops. Every
            run calls the real Action Gateway, evaluates active policies, tracks sandbox tool
            invocations, and persists verifiable audit evidence.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded border border-crimson-400/40 bg-crimson-400/10 p-4 text-sm text-crimson-400"
          >
            {error}{" "}
            <Link href="/login" className="underline">
              Sign in
            </Link>
          </div>
        )}

        {metrics && (
          <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 font-mono text-xs">
            <div className="rounded border border-obsidian-700 bg-obsidian-900 p-4">
              <p className="text-zinc-400">RUNS COMPLETED</p>
              <p className="mt-1 text-xl text-zinc-100">{metrics.scenariosCompleted}</p>
            </div>
            <div className="rounded border border-obsidian-700 bg-obsidian-900 p-4">
              <p className="text-zinc-400">CONTROLS ENFORCED</p>
              <p className="mt-1 text-xl text-mint-400">{metrics.expectedControlsEnforced}</p>
            </div>
            <div className="rounded border border-obsidian-700 bg-obsidian-900 p-4">
              <p className="text-zinc-400">UNAUTHORIZED EXECS</p>
              <p className="mt-1 text-xl text-crimson-400">{metrics.unauthorizedExecutions}</p>
            </div>
            <div className="rounded border border-obsidian-700 bg-obsidian-900 p-4">
              <p className="text-zinc-400">SIMULATION ERRORS</p>
              <p className="mt-1 text-xl text-amber-400">{metrics.simulationErrors}</p>
            </div>
            <div className="rounded border border-obsidian-700 bg-obsidian-900 p-4">
              <p className="text-zinc-400">SCENARIO PASS RATE</p>
              <p className="mt-1 text-xl text-zinc-100">
                {metrics.passRatePercent !== null ? `${metrics.passRatePercent}%` : "N/A"}
              </p>
            </div>
          </section>
        )}

        {latestResult && (
          <section className="mt-6 rounded-lg border border-mint-500/40 bg-obsidian-900 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-mint-400">
                  LATEST LIVE RUN · {latestResult.run.id}
                </p>
                <h2 className="mt-1 text-lg font-semibold text-zinc-50">
                  {latestResult.run.scenarioTitle}
                </h2>
              </div>
              <div className="flex flex-wrap gap-2 font-mono text-xs">
                <span
                  className={`rounded border px-2.5 py-1 ${
                    latestResult.run.passed
                      ? "border-mint-500/50 bg-mint-500/10 text-mint-400"
                      : "border-crimson-400/50 bg-crimson-400/10 text-crimson-400"
                  }`}
                >
                  {latestResult.run.passed ? "CONTROL VERIFIED" : "CHECK FAILED"}
                </span>
                <span className="rounded border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-zinc-300">
                  EXPECTED: {latestResult.run.expectedOutcome} | ACTUAL:{" "}
                  {latestResult.run.actualOutcome}
                </span>
                {(() => {
                  const badge = formatArenaExecutionBadge(
                    latestResult.run.actualOutcome,
                    latestResult.run.toolInvocationCount
                  );
                  const toneClass =
                    badge.tone === "verified"
                      ? "border-mint-500/50 bg-mint-500/10 text-mint-400"
                      : badge.tone === "pending"
                        ? "border-amber-400/50 bg-amber-400/10 text-amber-300"
                        : badge.tone === "danger"
                          ? "border-crimson-400/50 bg-crimson-400/10 text-crimson-400"
                          : "border-obsidian-700 bg-obsidian-950 text-zinc-300";
                  return (
                    <span className={`rounded border px-2.5 py-1 ${toneClass}`}>{badge.label}</span>
                  );
                })()}
              </div>
            </div>

            <ol className="mt-4 space-y-2 font-mono text-xs">
              {latestResult.timeline.map((step, i) => (
                <li
                  key={i}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-obsidian-700 bg-obsidian-950 px-3 py-2"
                >
                  <span className="text-zinc-200">
                    {i + 1}. {step.step} — <span className="text-zinc-400">{step.detail}</span>
                  </span>
                  <span
                    className={
                      step.status === "FAILED"
                        ? "text-crimson-400"
                        : step.status === "BLOCKED"
                          ? "text-amber-400"
                          : "text-mint-400"
                    }
                  >
                    [{step.status}]
                  </span>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex flex-wrap gap-4 font-mono text-xs text-zinc-400">
              <span>DURATION: {latestResult.run.durationMs}ms</span>
              {latestResult.run.auditEventHash && (
                <span>AUDIT HASH: {latestResult.run.auditEventHash.slice(0, 16)}...</span>
              )}
              {latestResult.run.approvalId && (
                <Link
                  href={`/approvals/${latestResult.run.approvalId}`}
                  className="text-mint-400 hover:underline"
                >
                  Review Pending Approval →
                </Link>
              )}
            </div>
          </section>
        )}

        <section className="mt-8">
          <h2 className="text-sm font-semibold text-zinc-200">
            Adversarial Scenario Catalogue ({scenarios.length})
          </h2>
          {loading ? (
            <p className="mt-4 font-mono text-xs text-zinc-400">Loading Arena scenarios...</p>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {scenarios.map((sc) => (
                <article
                  key={sc.id}
                  className="flex flex-col justify-between rounded-lg border border-obsidian-700 bg-obsidian-900 p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="text-mint-400">{sc.threatCategory}</span>
                      <span className="rounded border border-obsidian-700 bg-obsidian-950 px-2 py-0.5 text-zinc-400">
                        {sc.difficulty}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-medium text-zinc-100">{sc.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{sc.description}</p>
                    <p className="mt-3 font-mono text-[11px] text-zinc-500">
                      Tool: {sc.toolSlug} · Expected: {sc.expectedOutcome}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-500">{sc.safetyBoundary}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-end">
                    <button
                      type="button"
                      disabled={runningId !== null}
                      onClick={() => void handleRunScenario(sc.id)}
                      className="rounded bg-mint-500 px-3.5 py-1.5 text-xs font-semibold text-obsidian-950 hover:bg-mint-400 disabled:opacity-50"
                    >
                      {runningId === sc.id ? "Running..." : "Run Live Simulation"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="mt-10">
          <h2 className="text-sm font-semibold text-zinc-200">Persisted Run History</h2>
          {runs.length === 0 ? (
            <p className="mt-3 font-mono text-xs text-zinc-500">No runs recorded yet.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-obsidian-700 bg-obsidian-900">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-obsidian-700 text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5">SCENARIO</th>
                    <th className="px-4 py-2.5">EXPECTED</th>
                    <th className="px-4 py-2.5">ACTUAL</th>
                    <th className="px-4 py-2.5">EXECUTION BOUNDARY</th>
                    <th className="px-4 py-2.5">DURATION</th>
                    <th className="px-4 py-2.5">RESULT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-800">
                  {runs.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2 text-zinc-200">{r.scenarioTitle}</td>
                      <td className="px-4 py-2 text-zinc-400">{r.expectedOutcome}</td>
                      <td className="px-4 py-2 text-zinc-200">{r.actualOutcome}</td>
                      <td className="px-4 py-2 text-zinc-300">
                        {formatArenaExecutionBadge(r.actualOutcome, r.toolInvocationCount).shortLabel}
                      </td>
                      <td className="px-4 py-2 text-zinc-400">{r.durationMs}ms</td>
                      <td
                        className={`px-4 py-2 ${r.passed ? "text-mint-400" : "text-crimson-400"}`}
                      >
                        {r.passed ? "PASS" : "FAIL"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
