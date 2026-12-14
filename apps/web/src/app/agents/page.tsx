"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface AgentItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  roles: string[];
  allowedToolSlugs: string[];
  rateLimitPerMinute: number;
  dailyQuota: number;
  createdAt: string;
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/v1/agents");
        const data = (await res.json()) as { agents?: AgentItem[]; error?: { message: string } };
        if (!res.ok) {
          setError(data.error?.message ?? "Authentication required");
          return;
        }
        setAgents(data.agents ?? []);
      } catch {
        setError("Network error while loading agents");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="border-b border-obsidian-700 pb-6">
          <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
            Agent Identity Registry
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-zinc-50">Registered Agents</h1>
        </div>

        {error && (
          <div role="alert" className="mt-6 rounded border border-crimson-400/40 bg-crimson-400/10 p-4 text-sm text-crimson-400">
            {error}{" "}
            <Link href="/login" className="underline">Sign in</Link>
          </div>
        )}

        {loading ? (
          <p className="mt-6 font-mono text-xs text-zinc-400">Loading registered agents...</p>
        ) : agents.length === 0 && !error ? (
          <p className="mt-6 font-mono text-xs text-zinc-500">No agents registered in this workspace.</p>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {agents.map((a) => (
              <article key={a.id} className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-medium text-zinc-100">{a.name}</h2>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                      a.status === "ACTIVE"
                        ? "border-mint-500/40 bg-mint-500/10 text-mint-400"
                        : "border-crimson-400/40 bg-crimson-400/10 text-crimson-400"
                    }`}
                  >
                    {a.status}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-zinc-400">
                  {a.slug} · {a.id}
                </p>
                {a.description && <p className="mt-2 text-xs text-zinc-400">{a.description}</p>}
                <p className="mt-3 font-mono text-[11px] text-zinc-500">
                  Roles: {a.roles.join(", ") || "none"} · Rate: {a.rateLimitPerMinute}/min · Quota: {a.dailyQuota}/day
                </p>
                <p className="mt-1 font-mono text-[11px] text-zinc-500">
                  Tools: {a.allowedToolSlugs.join(", ") || "none"}
                </p>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
