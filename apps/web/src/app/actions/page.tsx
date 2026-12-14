"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface ActivityItem {
  id: string;
  agentName: string;
  toolSlug: string;
  actionName: string;
  payloadHash: string;
  status: string;
  decision: string | null;
  riskScore: number | null;
  riskBand: string | null;
  approvalId: string | null;
  approvalStatus: string | null;
  executionStatus: string | null;
  createdAt: string;
}

export default function ActionsPage() {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [decision, setDecision] = useState("");
  const [toolSlug, setToolSlug] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadActivity = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (decision) sp.set("decision", decision);
      if (toolSlug.trim()) sp.set("toolSlug", toolSlug.trim());
      const res = await fetch(`/api/v1/dashboard/activity?${sp.toString()}`);
      const data = (await res.json()) as { items?: ActivityItem[]; error?: { message: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Authentication required");
        return;
      }
      setItems(data.items ?? []);
    } catch {
      setError("Network error while loading action activity");
    } finally {
      setLoading(false);
    }
  }, [decision, toolSlug]);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-7xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-obsidian-700 pb-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
              Action Gateway Telemetry
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-50">Actions &amp; Executions</h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by decision"
              value={decision}
              onChange={(e) => setDecision(e.target.value)}
              className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 font-mono text-xs text-zinc-200"
            >
              <option value="">ALL DECISIONS</option>
              <option value="ALLOW">ALLOW</option>
              <option value="DENY">DENY</option>
              <option value="REQUIRE_APPROVAL">REQUIRE_APPROVAL</option>
            </select>
            <input
              type="text"
              placeholder="Filter toolSlug..."
              value={toolSlug}
              onChange={(e) => setToolSlug(e.target.value)}
              aria-label="Filter by tool slug"
              className="w-48 rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 font-mono text-xs text-zinc-200 placeholder:text-zinc-500"
            />
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-6 rounded border border-crimson-400/40 bg-crimson-400/10 p-4 text-sm text-crimson-400">
            {error}{" "}
            <Link href="/login" className="underline">Sign in</Link>
          </div>
        )}

        {loading ? (
          <p className="mt-6 font-mono text-xs text-zinc-400">Loading action activity...</p>
        ) : items.length === 0 && !error ? (
          <p className="mt-6 font-mono text-xs text-zinc-500">No actions recorded yet.</p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-lg border border-obsidian-700 bg-obsidian-900">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-obsidian-700 text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">AGENT</th>
                  <th className="px-4 py-2.5">TOOL</th>
                  <th className="px-4 py-2.5">DECISION</th>
                  <th className="px-4 py-2.5">STATUS</th>
                  <th className="px-4 py-2.5">RISK</th>
                  <th className="px-4 py-2.5">HASH</th>
                  <th className="px-4 py-2.5">APPROVAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-obsidian-800">
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="px-4 py-2 text-zinc-200">{it.agentName}</td>
                    <td className="px-4 py-2 text-zinc-300">{it.toolSlug}</td>
                    <td className="px-4 py-2 text-mint-400">{it.decision ?? "N/A"}</td>
                    <td className="px-4 py-2 text-zinc-300">{it.status}</td>
                    <td className="px-4 py-2 text-zinc-300">
                      {it.riskScore !== null ? `${it.riskScore} (${it.riskBand})` : "N/A"}
                    </td>
                    <td className="px-4 py-2 text-zinc-500">{it.payloadHash.slice(0, 12)}...</td>
                    <td className="px-4 py-2">
                      {it.approvalId ? (
                        <Link
                          href={`/approvals/${it.approvalId}`}
                          className="text-mint-400 hover:underline"
                        >
                          {it.approvalStatus ?? "VIEW"}
                        </Link>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
