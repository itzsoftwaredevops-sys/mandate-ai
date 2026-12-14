"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface PolicyItem {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: string;
  currentActiveVersionId: string | null;
  isEnabled: boolean;
  updatedAt: string;
}

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<PolicyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/v1/policies");
        const data = (await res.json()) as { policies?: PolicyItem[]; error?: { message: string } };
        if (!res.ok) {
          setError(data.error?.message ?? "Authentication required");
          return;
        }
        setPolicies(data.policies ?? []);
      } catch {
        setError("Network error while loading policies");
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
            Deterministic Authorization Rules
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-zinc-50">Governance Policies</h1>
        </div>

        {error && (
          <div role="alert" className="mt-6 rounded border border-crimson-400/40 bg-crimson-400/10 p-4 text-sm text-crimson-400">
            {error}{" "}
            <Link href="/login" className="underline">Sign in</Link>
          </div>
        )}

        {loading ? (
          <p className="mt-6 font-mono text-xs text-zinc-400">Loading policies...</p>
        ) : policies.length === 0 && !error ? (
          <p className="mt-6 font-mono text-xs text-zinc-500">No policies configured yet.</p>
        ) : (
          <div className="mt-6 space-y-3">
            {policies.map((p) => (
              <article key={p.id} className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-medium text-zinc-100">{p.name}</h2>
                    <p className="mt-1 font-mono text-xs text-zinc-400">
                      {p.slug} · Active Version: {p.currentActiveVersionId ?? "none"}
                    </p>
                  </div>
                  <span
                    className={`rounded border px-2.5 py-0.5 font-mono text-[11px] ${
                      p.status === "ACTIVE"
                        ? "border-mint-500/40 bg-mint-500/10 text-mint-400"
                        : "border-obsidian-700 bg-obsidian-950 text-zinc-400"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                {p.description && <p className="mt-2 text-xs text-zinc-400">{p.description}</p>}
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
