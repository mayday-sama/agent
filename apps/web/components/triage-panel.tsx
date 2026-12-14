"use client";

import type { AgentEvent } from "@soc/agent";
import type { Alert, Label, Verdict } from "@soc/core/schemas";
import { useRef, useState } from "react";
import { SeverityBadge, VerdictBadge } from "./badges";

const MODELS = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
];

type Step =
  | { kind: "thinking"; text: string }
  | { kind: "tool"; id: string; name: string; input: unknown; output?: string; is_error?: boolean; ms?: number }
  | { kind: "note"; text: string; tone: "info" | "error" };

export function TriagePanel({ alert, label, onEdit }: { alert: Alert; label: Label | null; onEdit?: () => void }) {
  const [model, setModel] = useState(MODELS[0]?.id ?? "");
  const [steps, setSteps] = useState<Step[]>([]);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [done, setDone] = useState<Extract<AgentEvent, { type: "done" }> | null>(null);
  const [running, setRunning] = useState(false);
  const [showLabel, setShowLabel] = useState(false);
  const abort = useRef<AbortController | null>(null);

  function apply(event: AgentEvent) {
    switch (event.type) {
      case "thinking":
        setSteps((s) => [...s, { kind: "thinking", text: event.text }]);
        break;
      case "tool_call":
        setSteps((s) => [...s, { kind: "tool", id: event.id, name: event.name, input: event.input }]);
        break;
      case "tool_result":
        setSteps((s) =>
          s.map((step) =>
            step.kind === "tool" && step.id === event.id ? { ...step, output: event.output, is_error: event.is_error, ms: event.ms } : step,
          ),
        );
        break;
      case "retry":
        setSteps((s) => [...s, { kind: "note", tone: "info", text: `Output did not match the schema, asking again (${event.reason})` }]);
        break;
      case "error":
        setSteps((s) => [...s, { kind: "note", tone: "error", text: event.message }]);
        break;
      case "verdict":
        setVerdict(event.verdict);
        break;
      case "done":
        setDone(event);
        break;
    }
  }

  async function run() {
    setSteps([]);
    setVerdict(null);
    setDone(null);
    setRunning(true);
    abort.current = new AbortController();
    try {
      const res = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alert, model }),
        signal: abort.current.signal,
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      // Read the NDJSON stream line by line as it arrives.
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) if (line.trim()) apply(JSON.parse(line) as AgentEvent);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") setSteps((s) => [...s, { kind: "note", tone: "error", text: (err as Error).message }]);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="font-mono text-sm text-zinc-500">{alert.id}</span>
          <SeverityBadge value={alert.rule.severity} />
          {onEdit && (
            <button type="button" onClick={onEdit} className="ml-auto text-xs text-zinc-400 hover:text-zinc-100">
              Edit alert
            </button>
          )}
        </div>
        <h1 className="text-xl font-semibold text-zinc-100">{alert.rule.name}</h1>
        <pre className="max-h-[32rem] overflow-auto rounded-lg border border-zinc-800 bg-zinc-900 p-4 font-mono text-xs leading-relaxed text-zinc-300">
          {JSON.stringify(alert, null, 2)}
        </pre>
        {label && (
          <div className="rounded-lg border border-zinc-800 p-4 text-sm">
            <button type="button" onClick={() => setShowLabel((v) => !v)} className="text-zinc-400 hover:text-zinc-100">
              {showLabel ? "Hide" : "Show"} the expected answer (hand-written label)
            </button>
            {showLabel && (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <VerdictBadge value={label.verdict} />
                  <SeverityBadge value={label.severity} />
                  {label.technique && <span className="font-mono text-xs text-zinc-300">{label.technique}</span>}
                  {label.prompt_injection && <span className="text-xs text-fuchsia-300">contains a prompt injection</span>}
                </div>
                <p className="text-zinc-400">{label.notes}</p>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            disabled={running}
            className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm"
          >
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {running ? (
            <button
              type="button"
              onClick={() => abort.current?.abort()}
              className="rounded-md border border-zinc-600 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={run}
              className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white"
            >
              Run triage
            </button>
          )}
          {running && <span className="animate-pulse text-sm text-zinc-400">Agent working...</span>}
          {done && (
            <span className="text-xs text-zinc-500">
              {done.turns} turns, {(done.ms / 1000).toFixed(1)} s, ${done.cost_usd.toFixed(4)}
            </span>
          )}
        </div>

        <ol className="space-y-3">
          {steps.map((step, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps are only appended
            <li key={i}>
              <StepView step={step} />
            </li>
          ))}
        </ol>

        {verdict && <VerdictView verdict={verdict} />}
      </section>
    </div>
  );
}

function StepView({ step }: { step: Step }) {
  if (step.kind === "thinking") {
    return <p className="border-l-2 border-zinc-700 pl-3 text-sm italic text-zinc-400">{step.text}</p>;
  }
  if (step.kind === "note") {
    return (
      <p className={`rounded px-3 py-2 text-sm ${step.tone === "error" ? "bg-red-500/10 text-red-300" : "bg-zinc-800 text-zinc-300"}`}>
        {step.text}
      </p>
    );
  }
  return (
    <details className="group rounded-lg border border-zinc-800 bg-zinc-900/60">
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-xs text-sky-300">{step.name}</span>
        <span className="truncate font-mono text-xs text-zinc-400">{JSON.stringify(step.input)}</span>
        <span className="ml-auto shrink-0 text-xs text-zinc-500">
          {step.output === undefined ? "running..." : step.is_error ? "error" : `${step.ms} ms`}
        </span>
      </summary>
      {step.output !== undefined && (
        <div className="border-t border-zinc-800 px-3 py-2">
          <ToolOutput name={step.name} output={step.output} />
        </div>
      )}
    </details>
  );
}

function ToolOutput({ name, output }: { name: string; output: string }) {
  if (name === "search_knowledge") {
    try {
      const hits = JSON.parse(output) as { ref: string; title: string; content: string }[];
      return (
        <ul className="space-y-2">
          {hits.map((h) => (
            <li key={h.ref + h.title}>
              <div className="flex gap-2 text-xs">
                <span className="font-mono text-violet-300">{h.ref}</span>
                <span className="text-zinc-300">{h.title}</span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs text-zinc-500">{h.content}</p>
            </li>
          ))}
        </ul>
      );
    } catch {
      // fall through to raw output
    }
  }
  return <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs text-zinc-400">{output}</pre>;
}

function VerdictView({ verdict }: { verdict: Verdict }) {
  return (
    <div className="space-y-4 rounded-lg border border-zinc-700 bg-zinc-900 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <VerdictBadge value={verdict.verdict} />
        <SeverityBadge value={verdict.severity} />
        <span className="text-xs text-zinc-500">confidence {verdict.confidence}</span>
        {verdict.attack_technique && (
          <a
            href={`https://attack.mitre.org/techniques/${verdict.attack_technique.id.replace(".", "/")}/`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-xs text-violet-300 hover:underline"
          >
            {verdict.attack_technique.id} {verdict.attack_technique.name}
          </a>
        )}
        {verdict.case_id && <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-200">case {verdict.case_id}</span>}
      </div>
      <p className="text-zinc-100">{verdict.summary}</p>
      <p className="text-sm leading-relaxed text-zinc-400">{verdict.reasoning}</p>
      {verdict.recommended_actions.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">Recommended actions</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-300">
            {verdict.recommended_actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {verdict.sources.map((s) => (
          <span key={s} className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-400">
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}
