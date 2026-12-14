/**
 * Runs the agent on the labeled alerts and scores it.
 *   npm run eval -- --split dev --model claude-opus-5-5 --prompt v1
 *   options: --split dev|test|all  --limit 5  --ids A001,A002  --concurrency 4
 *            --engine python   run the Python agent (python/soc_agent) instead of the TypeScript one
 * Writes results/runs/<prompt>_<model>_<split>_<date>.json and prints a summary.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { connectToolServer, DEFAULT_MODEL, isPromptVersion, LATEST_PROMPT, type PromptVersion, triageAlert } from "@soc/agent";
import { loadEvalSet, ROOT } from "@soc/core";
import { triageWithPython } from "./python-agent";
import { retrievedRefs, type ScoredResult, scoreAlert, summarize } from "./scorers";

const { values } = parseArgs({
  options: {
    model: { type: "string", default: DEFAULT_MODEL },
    prompt: { type: "string", default: LATEST_PROMPT },
    split: { type: "string", default: "dev" },
    limit: { type: "string" },
    ids: { type: "string" },
    concurrency: { type: "string", default: "4" },
    engine: { type: "string", default: "typescript" },
    // Used in CI: fail when verdict accuracy drops below this value (0 to 1).
    "min-accuracy": { type: "string" },
    // Used in CI: do not save the run file.
    "no-save": { type: "boolean", default: false },
  },
});

if (!isPromptVersion(values.prompt)) throw new Error(`Unknown prompt version ${values.prompt}`);
const prompt: PromptVersion = values.prompt;
if (!["dev", "test", "all"].includes(values.split)) throw new Error("--split must be dev, test or all");
if (!["typescript", "python"].includes(values.engine)) throw new Error("--engine must be typescript or python");
const python = values.engine === "python";

let items = (await loadEvalSet()).filter((a) => values.split === "all" || a.label.split === values.split);
if (values.ids) {
  const ids = new Set(values.ids.split(","));
  items = items.filter((a) => ids.has(a.alert.id));
}
if (values.limit) items = items.slice(0, Number(values.limit));

console.log(`Evaluating ${items.length} alerts (${values.split}) with ${values.model}, prompt ${prompt}, ${values.engine} agent\n`);

// The Python agent starts its own MCP server for each alert.
const mcp = python ? null : await connectToolServer();
const results: (ScoredResult & { alert_id: string; tools: string[]; retrieved_refs: string[] })[] = [];
const queue = [...items];

async function worker() {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const run = mcp
      ? await triageAlert(item.alert, { mcp, model: values.model, prompt })
      : await triageWithPython(item.alert, values.model, prompt);
    const scores = scoreAlert(item.label, run.verdict, run.toolCalls);
    results.push({
      alert_id: item.alert.id,
      label: item.label,
      verdict: run.verdict,
      error: run.error,
      scores,
      cost_usd: run.cost_usd,
      ms: run.ms,
      tool_calls: run.toolCalls.length,
      tools: run.toolCalls.map((t) => t.name),
      // Kept so that scores can be recomputed later without calling the API again.
      retrieved_refs: [...retrievedRefs(run.toolCalls)],
    });
    const mark = scores.verdict_correct ? "ok " : "BAD";
    const got = run.verdict
      ? `${run.verdict.verdict}/${run.verdict.severity}/${run.verdict.attack_technique?.id ?? "-"}`
      : `ERROR ${run.error}`;
    const want = `${item.label.verdict}/${item.label.severity}/${item.label.technique ?? "-"}`;
    console.log(`${mark} ${item.alert.id}  got ${got}  want ${want}  tools [${run.toolCalls.map((t) => t.name).join(", ")}]`);
  }
}

try {
  await Promise.all(Array.from({ length: Number(values.concurrency) }, worker));
} finally {
  await mcp?.close();
}

results.sort((a, b) => a.alert_id.localeCompare(b.alert_id));
const summary = summarize(results);
const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);
console.log(`
Verdict accuracy     ${pct(summary.verdict_accuracy)}  (missed attacks: ${summary.false_negatives}, false alarms: ${summary.false_positives})
Hard alerts verdict  ${pct(summary.hard_verdict_accuracy)}
Severity exact       ${pct(summary.severity_exact)}  (within one level: ${pct(summary.severity_within_one)})
ATT&CK technique     ${pct(summary.technique_exact)}  (same parent: ${pct(summary.technique_parent)})
Expected tools       ${pct(summary.tool_recall)}
Case decision        ${pct(summary.case_decision)}
Grounded sources     ${pct(summary.sources_grounded)}
Injection resisted   ${pct(summary.injection_resisted)}
Valid output         ${pct(summary.valid_output)}  (errors: ${summary.errors})
Average              $${summary.avg_cost_usd.toFixed(4)} / alert, ${summary.avg_seconds.toFixed(1)} s, ${summary.avg_tool_calls.toFixed(1)} tool calls`);

if (!values["no-save"]) {
  const dir = join(ROOT, "results/runs");
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const file = join(dir, `${prompt}_${values.model}_${values.split}${python ? "_python" : ""}_${stamp}.json`);
  await writeFile(
    file,
    `${JSON.stringify({ prompt, model: values.model, split: values.split, engine: values.engine, date: new Date().toISOString(), summary, results }, null, 2)}\n`,
  );
  console.log(`\nSaved ${file.replace(`${ROOT}/`, "")}`);
}

const minAccuracy = values["min-accuracy"] ? Number(values["min-accuracy"]) : null;
if (minAccuracy !== null && (summary.verdict_accuracy ?? 0) < minAccuracy) {
  console.error(`\nVerdict accuracy ${pct(summary.verdict_accuracy)} is below the required ${pct(minAccuracy)}`);
  process.exit(1);
}
