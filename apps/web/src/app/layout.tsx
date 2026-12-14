import type { Metadata } from "next";
import { Inter, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MANDATE AI — The Trust & Control Plane for Autonomous AI Agents",
  description:
    "Every AI action must earn permission. Deterministic policy enforcement, transparent risk scoring, cryptographically bound human approvals, and tamper-evident audit trails.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${ibmPlexMono.variable} dark`}>
      <body className="min-h-screen bg-obsidian-950 font-sans text-zinc-100">{children}</body>
    </html>
  );
}
