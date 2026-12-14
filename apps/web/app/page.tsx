import Link from "next/link";
import { SeverityBadge } from "@/components/badges";
import { loadAlerts } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const alerts = await loadAlerts();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-zinc-100">Alert queue</h1>
        <p className="mt-1 max-w-3xl text-sm text-zinc-400">
          {alerts.length} synthetic alerts from a fictional company. Open one and run the agent: it searches MITRE ATT&CK, Sigma rules and
          runbooks, calls investigation tools through an MCP server, and returns a structured verdict with its sources.
        </p>
      </div>
      <div className="overflow-hidden rounded-lg border border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-900 text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-2">Id</th>
              <th className="px-4 py-2">Rule</th>
              <th className="px-4 py-2">Source</th>
              <th className="px-4 py-2">Host / user</th>
              <th className="px-4 py-2">Rule severity</th>
              <th className="px-4 py-2">Time (UTC)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {alerts.map(({ alert }) => (
              <tr key={alert.id} className="hover:bg-zinc-900/60">
                <td className="px-4 py-2 font-mono text-zinc-400">
                  <Link href={`/alerts/${alert.id}`} className="hover:text-zinc-100">
                    {alert.id}
                  </Link>
                </td>
                <td className="px-4 py-2">
                  <Link href={`/alerts/${alert.id}`} className="text-zinc-100 hover:underline">
                    {alert.rule.name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-zinc-400">{alert.source}</td>
                <td className="px-4 py-2 font-mono text-xs text-zinc-400">{alert.host?.hostname ?? alert.user ?? "-"}</td>
                <td className="px-4 py-2">
                  <SeverityBadge value={alert.rule.severity} />
                </td>
                <td className="px-4 py-2 font-mono text-xs text-zinc-500">{alert.timestamp.slice(0, 16).replace("T", " ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
