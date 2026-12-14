"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bot,
  FileCheck2,
  LayoutDashboard,
  LogIn,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/arena", label: "Arena", icon: ShieldAlert },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/policies", label: "Policies", icon: Scale },
  { href: "/approvals", label: "Approvals", icon: ShieldCheck },
  { href: "/actions", label: "Actions", icon: Activity },
  { href: "/audit", label: "Audit", icon: FileCheck2 },
  { href: "/login", label: "Sign In", icon: LogIn },
];

export function ControlPlaneNav() {
  const pathname = usePathname();

  return (
    <header className="border-b border-obsidian-700 bg-obsidian-900/95">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-mint-500/40 bg-obsidian-950 font-mono text-xs font-semibold text-mint-400">
            M
          </div>
          <div>
            <p className="text-sm font-semibold tracking-wider text-zinc-100">MANDATE AI</p>
            <p className="font-mono text-[10px] text-zinc-400">TRUST &amp; CONTROL PLANE</p>
          </div>
        </Link>

        <nav
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Control Plane Navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition focus:outline-none focus:ring-1 focus:ring-mint-500 ${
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
