import Link from "next/link";
import { ShieldCheck, Lock, FileCheck2, Activity, ShieldAlert } from "lucide-react";

const PILLARS = [
  {
    icon: ShieldCheck,
    title: "Deterministic Policy Engine",
    description:
      "Constrained JSON policy DSL with deny-by-default semantics. Explicit deny always wins; AI never authorizes its own actions.",
  },
  {
    icon: Activity,
    title: "Transparent Risk Intelligence",
    description:
      "Configurable 0–100 weighted scoring with conservative missing-factor fallbacks and explicit separation from authorization.",
  },
  {
    icon: Lock,
    title: "Hash-Bound Human Approvals",
    description:
      "Approvals bind to canonical SHA-256 payload hashes, agent identity, policy versions, and expiry. Modified payloads cannot execute.",
  },
  {
    icon: FileCheck2,
    title: "Ed25519 Cryptographic Audit",
    description:
      "Append-only per-tenant SHA-256 hash chain with Ed25519-signed checkpoints and offline CLI verification.",
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-6 py-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-obsidian-700 pb-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-mint-500/40 bg-obsidian-900 font-mono text-sm font-semibold text-mint-400">
            M
          </div>
          <div>
            <p className="text-sm font-semibold tracking-wider text-zinc-100">MANDATE AI</p>
            <p className="font-mono text-xs text-zinc-400">TRUST &amp; CONTROL PLANE</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/dashboard"
            className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500"
          >
            Dashboard
          </Link>
          <Link
            href="/arena"
            className="rounded border border-mint-500/40 bg-mint-500/10 px-3 py-1.5 text-xs font-medium text-mint-400 hover:bg-mint-500/20"
          >
            MANDATE Arena
          </Link>
          <Link
            href="/login"
            className="rounded bg-mint-500 px-3 py-1.5 text-xs font-semibold text-obsidian-950 hover:bg-mint-400"
          >
            Sign In
          </Link>
        </div>
      </header>

      <section className="py-16">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-mint-400">
          Autonomous Agent Governance Infrastructure
        </p>
        <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
          Every AI action must earn permission.
        </h1>
        <p className="mt-6 max-w-2xl text-base leading-relaxed text-zinc-400">
          MANDATE AI authenticates autonomous agents, evaluates proposed tool invocations through a
          deterministic policy engine, enforces cryptographically bound human approvals, executes
          only authorized sandbox tools, and records independently verifiable audit trails.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/arena"
            className="inline-flex items-center gap-2 rounded bg-mint-500 px-4 py-2.5 text-sm font-semibold text-obsidian-950 hover:bg-mint-400"
          >
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Launch MANDATE Arena
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded border border-obsidian-700 bg-obsidian-900 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:border-zinc-500"
          >
            Open Operations Dashboard
          </Link>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2">
          {PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <article
                key={pillar.title}
                className="rounded-lg border border-obsidian-700 bg-obsidian-900/90 p-6"
              >
                <Icon className="h-5 w-5 text-mint-400" aria-hidden="true" />
                <h2 className="mt-4 text-base font-medium text-zinc-100">{pillar.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{pillar.description}</p>
              </article>
            );
          })}
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-obsidian-700 pt-6 font-mono text-xs text-zinc-500">
        <span>MANDATE AI // MODULAR MONOLITH CONTROL PLANE</span>
        <span>REST API: /api/v1</span>
      </footer>
    </main>
  );
}
