const SEVERITY: Record<string, string> = {
  low: "bg-zinc-700/60 text-zinc-200",
  medium: "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30",
  high: "bg-orange-500/15 text-orange-300 ring-1 ring-orange-500/30",
  critical: "bg-red-500/20 text-red-300 ring-1 ring-red-500/40",
};

export function SeverityBadge({ value }: { value: string }) {
  return <span className={`rounded px-2 py-0.5 text-xs font-medium uppercase ${SEVERITY[value] ?? SEVERITY.low}`}>{value}</span>;
}

export function VerdictBadge({ value }: { value: string }) {
  const tp = value === "true_positive";
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-semibold ${tp ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/40" : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"}`}
    >
      {tp ? "TRUE POSITIVE" : "FALSE POSITIVE"}
    </span>
  );
}
