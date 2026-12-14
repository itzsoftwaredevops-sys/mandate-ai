"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface AuditEventItem {
  id: string;
  sequenceNumber: number;
  eventType: string;
  actorType: string;
  actorId: string;
  resourceType: string;
  resourceId: string;
  eventHash: string;
  previousHash: string;
  createdAt: string;
}

interface CheckpointItem {
  id: string;
  fromSequence: number;
  upToSequence: number;
  headHash: string;
  signingKeyId: string;
  signatureAlgorithm: string;
  signature: string;
  createdAt: string;
}

interface VerificationReport {
  valid: boolean;
  status: "VALID" | "INVALID";
  checkedEvents: number;
  checkedCheckpoints: number;
  findings: Array<{ code: string; message: string }>;
}

export default function AuditPage() {
  const [events, setEvents] = useState<AuditEventItem[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointItem[]>([]);
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [evRes, cpRes] = await Promise.all([
        fetch("/api/v1/audit/events?limit=50"),
        fetch("/api/v1/audit/checkpoints"),
      ]);
      const evData = (await evRes.json()) as {
        events?: AuditEventItem[];
        error?: { message: string };
      };
      const cpData = (await cpRes.json()) as {
        checkpoints?: CheckpointItem[];
        error?: { message: string };
      };
      if (!evRes.ok) {
        setError(evData.error?.message ?? "Failed to load audit events (sign in required)");
        return;
      }
      setEvents(evData.events ?? []);
      setCheckpoints(cpData.checkpoints ?? []);
    } catch {
      setError("Network error while loading audit evidence");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateCheckpoint() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/audit/checkpoints", { method: "POST" });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to create checkpoint");
        return;
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/audit/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        report?: VerificationReport;
        error?: { message: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Verification failed");
        return;
      }
      setReport(data.report ?? null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-obsidian-700 pb-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
              Tamper-Evident Hash Chain &amp; Ed25519 Checkpoints
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-50">Audit Evidence</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateCheckpoint()}
              className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-mint-500 disabled:opacity-50"
            >
              Sign Checkpoint
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleVerify()}
              className="rounded bg-mint-500 px-3 py-1.5 text-xs font-semibold text-obsidian-950 hover:bg-mint-400 disabled:opacity-50"
            >
              Verify Chain &amp; Signatures
            </button>
            <a
              href="/api/v1/audit/export"
              download="mandate-audit-evidence.json"
              className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-500"
            >
              Export Evidence JSON
            </a>
          </div>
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

        {report && (
          <section
            className={`mt-6 rounded-lg border p-4 ${
              report.valid
                ? "border-mint-500/40 bg-mint-500/10 text-mint-400"
                : "border-crimson-400/40 bg-crimson-400/10 text-crimson-400"
            }`}
          >
            <p className="font-mono text-xs font-semibold">
              {report.valid ? "CRYPTOGRAPHICALLY VERIFIED" : "VERIFICATION FAILED"} — Checked{" "}
              {report.checkedEvents} events and {report.checkedCheckpoints} signed checkpoints
            </p>
            {report.findings.length > 0 && (
              <ul className="mt-2 list-disc pl-5 font-mono text-xs">
                {report.findings.map((f, i) => (
                  <li key={i}>
                    [{f.code}] {f.message}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="mt-8">
          <h2 className="text-sm font-semibold text-zinc-200">Signed Ed25519 Checkpoints</h2>
          {checkpoints.length === 0 ? (
            <p className="mt-2 font-mono text-xs text-zinc-500">
              No checkpoints signed yet. Click &ldquo;Sign Checkpoint&rdquo; to anchor the current
              audit chain.
            </p>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {checkpoints.map((cp) => (
                <div
                  key={cp.id}
                  className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-4 font-mono text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-mint-400">
                      SEQ {cp.fromSequence}..{cp.upToSequence}
                    </span>
                    <span className="text-zinc-400">{cp.signatureAlgorithm}</span>
                  </div>
                  <p className="mt-2 text-zinc-300">KEY: {cp.signingKeyId}</p>
                  <p className="mt-1 truncate text-zinc-400">HEAD: {cp.headHash}</p>
                  <p className="mt-1 truncate text-zinc-500">SIG: {cp.signature}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="mt-8">
          <h2 className="text-sm font-semibold text-zinc-200">Append-Only Audit Events</h2>
          {loading ? (
            <p className="mt-3 font-mono text-xs text-zinc-400">Loading events...</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-obsidian-700 bg-obsidian-900">
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-obsidian-700 text-zinc-400">
                  <tr>
                    <th className="px-4 py-2.5">SEQ</th>
                    <th className="px-4 py-2.5">EVENT</th>
                    <th className="px-4 py-2.5">ACTOR</th>
                    <th className="px-4 py-2.5">EVENT HASH</th>
                    <th className="px-4 py-2.5">TIMESTAMP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-obsidian-800">
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-2 text-zinc-300">#{ev.sequenceNumber}</td>
                      <td className="px-4 py-2 text-mint-400">{ev.eventType}</td>
                      <td className="px-4 py-2 text-zinc-300">
                        {ev.actorType}:{ev.actorId.slice(0, 10)}
                      </td>
                      <td className="px-4 py-2 text-zinc-400">{ev.eventHash.slice(0, 18)}...</td>
                      <td className="px-4 py-2 text-zinc-500">{ev.createdAt}</td>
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
