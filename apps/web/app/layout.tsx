import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "SOC triage agent",
  description: "An LLM agent that triages security alerts with RAG and MCP tools",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        <header className="border-b border-zinc-800">
          <nav className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-4 text-sm">
            <Link href="/" className="font-semibold text-zinc-100">
              SOC triage agent
            </Link>
            <Link href="/" className="text-zinc-400 hover:text-zinc-100">
              Alerts
            </Link>
            <Link href="/try" className="text-zinc-400 hover:text-zinc-100">
              Paste an alert
            </Link>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
