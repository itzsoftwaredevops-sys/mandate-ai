"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface OverviewResponse {
  organization: { id: string; slug: string; name: string };
  metrics: {
    agents: { total: number; active: number; suspended: number; revoked: number };
    actions: {
      total: number;
      executed: number;
      denied: number;
      failed: number;
      requiresApproval: number;
    };
    approvals: { pending: number; approved: number; rejected: number };
    security: { activePolicies: number; highAndCriticalRiskActions: number };
  };
  recentAuditEvents: Array<{
    id: string;
    sequenceNumber: number;
    eventType: string;
    actorType: string;
    eventHash: string;
    createdAt: string;
  }>;
  latestCheckpoint: {
    id: string;
    fromSequence: number;
    upToSequence: number;
    signingKeyId: string;
    signatureAlgorithm: string;
    createdAt: string;
  } | null;
  recentArenaRuns: Array<{
    id: string;
    scenarioId: string;
    scenarioTitle: string;
    expectedOutcome: string;
    actualOutcome: string;
    passed: boolean;
    toolInvocationCount: number;
    createdAt: string;
  }>;
}

interface RiskSummary {
  totalAssessments: number;
  averageScore: number;
  byBand: { LOW: number; MODERATE: number; HIGH: number; CRITICAL: number };
}

export default function DashboardPage() {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [riskSummary, setRiskSummary] = useState<RiskSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, rkRes] = await Promise.all([
        fetch("/api/v1/dashboard/overview"),
        fetch("/api/v1/dashboard/risk-summary"),
      ]);
      const ovData = (await ovRes.json()) as OverviewResponse & { error?: { message: string } };
      const rkData = (await rkRes.json()) as RiskSummary;
      if (!ovRes.ok) {
        setError(ovData.error?.message ?? "Authentication required to view operations dashboard");
        return;
      }
      setOverview(ovData);
      if (rkRes.ok) setRiskSummary(rkData);
    } catch {
      setError("Network error while loading dashboard metrics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-7xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-obsidian-700 pb-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
              Security Operations Overview
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-50">
              {overview ? overview.organization.name : "Control Plane Dashboard"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/arena"
              className="rounded bg-mint-500 px-3 py-1.5 text-xs font-semibold text-obsidian-950 hover:bg-mint-400"
            >
              Launch MANDATE Arena
            </Link>
            <button
              type="button"
              onClick={() => void loadData()}
              className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-obsidian-700 bg-obsidian-900/70 px-4 py-3">
          <p className="font-mono text-[11px] text-zinc-400">
            <span className="text-mint-400">ENFORCEMENT PIPELINE:</span> Agent Auth → Action Gateway
            → Deterministic Policy → Risk Score → Human Approval (if required) → Sandbox Tool →
            Ed25519 Audit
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

        {loading && (
          <p className="mt-8 font-mono text-xs text-zinc-400">
            Loading live tenant security telemetry...
          </p>
        )}

        {overview && (
          <div className="mt-8 space-y-8">
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-5">
                <p className="font-mono text-[11px] text-zinc-400">REGISTERED AGENTS</p>
                <p className="mt-2 font-mono text-2xl font-semibold text-zinc-50">
                  {overview.metrics.agents.total}
                </p>
                <p className="mt-1 font-mono text-xs text-zinc-400">
                  {overview.metrics.agents.active} active · {overview.metrics.agents.suspended}{" "}
                  suspended · {overview.metrics.agents.revoked} revoked
                </p>
              </div>

              <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-5">
                <p className="font-mono text-[11px] text-zinc-400">GATEWAY ACTIONS</p>
                <p className="mt-2 font-mono text-2xl font-semibold text-zinc-50">
                  {overview.metrics.actions.total}
                </p>
                <p className="mt-1 font-mono text-xs text-zinc-400">
                  <span className="text-mint-400">{overview.metrics.actions.executed} exec</span> ·{" "}
                  <span className="text-crimson-400">{overview.metrics.actions.denied} denied</span>
                </p>
              </div>

              <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-5">
                <p className="font-mono text-[11px] text-zinc-400">PENDING APPROVALS</p>
                <p className="mt-2 font-mono text-2xl font-semibold text-amber-400">
                  {overview.metrics.approvals.pending}
                </p>
                <p className="mt-1 font-mono text-xs text-zinc-400">
                  {overview.metrics.approvals.approved} approved ·{" "}
                  {overview.metrics.approvals.rejected} rejected
                </p>
              </div>

              <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-5">
                <p className="font-mono text-[11px] text-zinc-400">ACTIVE POLICIES &amp; RISK</p>
                <p className="mt-2 font-mono text-2xl font-semibold text-mint-400">
                  {overview.metrics.security.activePolicies}
                </p>
                <p className="mt-1 font-mono text-xs text-zinc-400">
                  {overview.metrics.security.highAndCriticalRiskActions} high/critical risk actions
                </p>
              </div>
            </section>

            {riskSummary && (
              <section className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">
                      Deterministic Risk Distribution
                    </h2>
                    <p className="font-mono text-[11px] text-zinc-400">
                      INFORMATIONAL ONLY — POLICY ENGINE REMAINS AUTHORITATIVE
                    </p>
                  </div>
                  <span className="font-mono text-xs text-zinc-300">
                    AVG SCORE: {riskSummary.averageScore}/100 ({riskSummary.totalAssessments}{" "}
                    assessments)
                  </span>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-4 font-mono text-xs">
                  {(["LOW", "MODERATE", "HIGH", "CRITICAL"] as const).map((band) => (
                    <div
                      key={band}
                      className="rounded border border-obsidian-700 bg-obsidian-950 p-3"
                    >
                      <p className="text-zinc-400">{band}</p>
                      <p className="mt-1 text-lg text-zinc-100">{riskSummary.byBand[band]}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-100">Recent Arena Runs</h2>
                  <Link href="/arena" className="font-mono text-xs text-mint-400 hover:underline">
                    Open Arena →
                  </Link>
                </div>
                {overview.recentArenaRuns.length === 0 ? (
                  <p className="mt-4 font-mono text-xs text-zinc-500">
                    No Arena simulations recorded yet. Run a scenario in MANDATE Arena.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2.5 font-mono text-xs">
                    {overview.recentArenaRuns.map((run) => (
                      <li
                        key={run.id}
                        className="flex items-center justify-between rounded border border-obsidian-700 bg-obsidian-950 px-3 py-2"
                      >
                        <span className="truncate text-zinc-200">{run.scenarioTitle}</span>
                        <span
                          className={
                            run.passed ? "text-mint-400" : "text-crimson-400"
                          }
                        >
                          {run.actualOutcome} (tools:{run.toolInvocationCount})
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-100">Recent Audit Events</h2>
                  <Link href="/audit" className="font-mono text-xs text-mint-400 hover:underline">
                    Verify Chain →
                  </Link>
                </div>
                {overview.latestCheckpoint && (
                  <p className="mt-2 font-mono text-[11px] text-mint-400">
                    Latest Ed25519 Checkpoint: seq {overview.latestCheckpoint.fromSequence}..
                    {overview.latestCheckpoint.upToSequence} ({overview.latestCheckpoint.signingKeyId})
                  </p>
                )}
                {overview.recentAuditEvents.length === 0 ? (
                  <p className="mt-4 font-mono text-xs text-zinc-500">No audit events yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2 font-mono text-xs">
                    {overview.recentAuditEvents.slice(0, 6).map((ev) => (
                      <li
                        key={ev.id}
                        className="flex items-center justify-between rounded border border-obsidian-700 bg-obsidian-950 px-3 py-1.5"
                      >
                        <span className="text-zinc-200">
                          #{ev.sequenceNumber} {ev.eventType}
                        </span>
                        <span className="text-zinc-500">{ev.eventHash.slice(0, 12)}...</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
