"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck, FileCheck2, LogIn } from "lucide-react";

export function ControlPlaneNav() {
  const pathname = usePathname();
  const navItems = [
    { href: "/approvals", label: "Approvals", icon: ShieldCheck },
    { href: "/audit", label: "Audit Evidence", icon: FileCheck2 },
    { href: "/login", label: "Sign In", icon: LogIn },
  ];

  return (
    <header className="border-b border-obsidian-700 bg-obsidian-900/95">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-mint-500/40 bg-obsidian-950 font-mono text-xs font-semibold text-mint-400">
            M
          </div>
          <div>
            <p className="text-sm font-semibold tracking-wider text-zinc-100">MANDATE AI</p>
            <p className="font-mono text-[11px] text-zinc-400">CONTROL PLANE</p>
          </div>
        </Link>

        <nav className="flex items-center gap-2" aria-label="Control Plane Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-mint-500/50 bg-mint-500/10 text-mint-400"
                    : "border-obsidian-700 bg-obsidian-950 text-zinc-300 hover:border-zinc-600 hover:text-zinc-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
