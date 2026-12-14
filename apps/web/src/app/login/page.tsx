"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ControlPlaneNav } from "@/components/control-plane-nav";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Authentication failed");
        return;
      }
      router.push("/approvals");
    } catch {
      setError("Network error while signing in");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-md px-6 py-16">
        <div className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
          <p className="font-mono text-xs uppercase tracking-widest text-mint-400">
            Operator Authentication
          </p>
          <h1 className="mt-2 text-xl font-semibold text-zinc-50">Sign in to MANDATE AI</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Session cookies are HttpOnly and server-side revocable. Authentication and RBAC roles
            are resolved exclusively server-side from your verified organization membership.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-zinc-300">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                placeholder="operator@organization.com"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded border border-obsidian-700 bg-obsidian-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-mint-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-zinc-300">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded border border-obsidian-700 bg-obsidian-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-mint-500 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded border border-crimson-400/40 bg-crimson-400/10 px-3 py-2 text-xs text-crimson-400"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded bg-mint-500 px-4 py-2 text-sm font-medium text-obsidian-950 hover:bg-mint-400 disabled:opacity-50"
            >
              {submitting ? "Authenticating..." : "Sign In"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
