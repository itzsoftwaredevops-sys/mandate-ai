"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface ApprovalItem {
  id: string;
  agentName?: string;
  agentSlug?: string;
  toolSlug: string;
  actionName: string;
  actionSummary: string;
  payloadHash: string;
  riskScore: number | null;
  riskLevel: string | null;
  status: string;
  effectiveStatus: string;
  actionStatus?: string;
  executionStatus?: string | null;
  expiresAt: string;
  createdAt: string;
}

const STATUS_FILTERS = ["ALL", "PENDING", "APPROVED", "CONSUMED", "REJECTED", "EXPIRED", "CANCELLED"];

function statusBadgeClass(status: string): string {
  switch (status) {
    case "PENDING":
      return "border-amber-400/40 bg-amber-400/10 text-amber-400";
    case "APPROVED":
    case "CONSUMED":
    case "SUCCEEDED":
    case "EXECUTED":
      return "border-mint-500/40 bg-mint-500/10 text-mint-400";
    case "REJECTED":
    case "FAILED":
    case "EXPIRED":
    case "CANCELLED":
      return "border-crimson-400/40 bg-crimson-400/10 text-crimson-400";
    default:
      return "border-obsidian-700 bg-obsidian-950 text-zinc-300";
  }
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [toolFilter, setToolFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (toolFilter.trim()) params.set("toolSlug", toolFilter.trim());
      const res = await fetch(`/api/v1/approvals?${params.toString()}`);
      const data = (await res.json()) as {
        approvals?: ApprovalItem[];
        pendingCount?: number;
        error?: { message: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to load approvals (sign in required)");
        setApprovals([]);
        return;
      }
      setApprovals(data.approvals ?? []);
      setPendingCount(data.pendingCount ?? 0);
    } catch {
      setError("Network error while loading approvals");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toolFilter]);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-obsidian-700 pb-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
              Human-in-the-Loop Enforcement
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-50">Approval Center</h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded border border-amber-400/40 bg-amber-400/10 px-3 py-1 font-mono text-xs text-amber-400">
              PENDING: {pendingCount}
            </span>
            <button
              type="button"
              onClick={() => void loadApprovals()}
              className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
            >
              Refresh
            </button>
          </div>
        </div>

        <section className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded border px-2.5 py-1 font-mono text-xs ${
                  statusFilter === st
                    ? "border-mint-500/50 bg-mint-500/10 text-mint-400"
                    : "border-obsidian-700 bg-obsidian-900 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <input
            type="text"
            placeholder="Filter by toolSlug..."
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value)}
            aria-label="Filter by tool slug"
            className="w-60 rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-mint-500 focus:outline-none"
          />
        </section>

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

        {loading ? (
          <p className="mt-8 font-mono text-xs text-zinc-400">Loading approval queue...</p>
        ) : approvals.length === 0 && !error ? (
          <div className="mt-8 rounded-lg border border-obsidian-700 bg-obsidian-900 p-8 text-center">
            <p className="text-sm text-zinc-300">No approval requests match the current filter.</p>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {approvals.map((item) => (
              <Link
                key={item.id}
                href={`/approvals/${item.id}`}
                className="block rounded-lg border border-obsidian-700 bg-obsidian-900 p-5 transition hover:border-mint-500/50"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      {item.actionSummary || `${item.toolSlug}.${item.actionName}`}
                    </p>
                    <p className="mt-1 font-mono text-xs text-zinc-400">
                      Agent: {item.agentName ?? item.agentSlug ?? "unknown"} | Tool: {item.toolSlug}{" "}
                      | Hash: {item.payloadHash.slice(0, 12)}...
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] ${statusBadgeClass(
                        item.effectiveStatus
                      )}`}
                    >
                      APPROVAL: {item.effectiveStatus}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] ${statusBadgeClass(
                        item.executionStatus ?? "NOT_EXECUTED"
                      )}`}
                    >
                      EXECUTION: {item.executionStatus ?? "NOT_EXECUTED"}
                    </span>
                    {item.riskScore !== null && (
                      <span className="rounded border border-obsidian-700 bg-obsidian-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                        RISK {item.riskScore}/100
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
