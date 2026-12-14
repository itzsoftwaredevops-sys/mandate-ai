import { ShieldCheck, Lock, FileCheck2, Activity } from "lucide-react";

const PILLARS = [
  {
    icon: ShieldCheck,
    title: "Deterministic Policy Engine",
    description:
      "Constrained JSON policy DSL with deny-by-default semantics. Explicit deny always wins; AI never authorizes its own actions.",
  },
  {
    icon: Activity,
    title: "Transparent Risk Scoring",
    description:
      "Configurable 0–100 weighted scoring across financial impact, permission sensitivity, data sensitivity, reversibility, and anomaly signals.",
  },
  {
    icon: Lock,
    title: "Hash-Bound Human Approvals",
    description:
      "Approvals bind to canonical SHA-256 payload hashes, agent identity, policy versions, and expiry. Modified payloads cannot execute.",
  },
  {
    icon: FileCheck2,
    title: "Tamper-Evident Audit Chain",
    description:
      "Append-only per-tenant SHA-256 hash chain with HMAC-signed checkpoints for cryptographic integrity verification.",
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-between px-6 py-12">
      <header className="flex items-center justify-between border-b border-obsidian-700 pb-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-mint-500/40 bg-obsidian-900 font-mono text-sm font-semibold text-mint-400">
            M
          </div>
          <div>
            <p className="text-sm font-semibold tracking-wider text-zinc-100">MANDATE AI</p>
            <p className="font-mono text-xs text-zinc-400">TRUST &amp; CONTROL PLANE</p>
          </div>
        </div>
        <span className="rounded border border-obsidian-700 bg-obsidian-900 px-3 py-1 font-mono text-xs text-mint-400">
          PHASE 0 // FOUNDATION
        </span>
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
          only authorized sandbox tools, and records verifiable audit trails.
        </p>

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
        <span>API: /api/v1/health</span>
      </footer>
    </main>
  );
}
