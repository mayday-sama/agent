/**
 * Triage one alert from the terminal.
 *   npm run triage -- A001                  an alert of the evaluation set
 *   npm run triage -- --file my-alert.json  any alert file
 *   npm run triage -- --stdin < alert.json  alert on standard input (used by the web app)
 *   options: --model claude-haiku-5-5 --prompt v1 --json (one JSON event per line)
 */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { AlertSchema, loadEvalSet } from "@soc/core";
import { type AgentEvent, DEFAULT_MODEL, triageAlert } from "./agent";
import { connectToolServer } from "./mcp";
import { isPromptVersion, LATEST_PROMPT } from "./prompts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    file: { type: "string" },
    stdin: { type: "boolean", default: false },
    model: { type: "string", default: DEFAULT_MODEL },
    prompt: { type: "string", default: LATEST_PROMPT },
    json: { type: "boolean", default: false },
  },
});

const promptVersion = values.prompt;
if (!isPromptVersion(promptVersion)) throw new Error(`Unknown prompt version ${promptVersion}`);

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const alert = values.stdin
  ? AlertSchema.parse(JSON.parse(await readStdin()))
  : values.file
    ? AlertSchema.parse(JSON.parse(await readFile(values.file, "utf8")))
    : (await loadEvalSet()).find((a) => a.alert.id === positionals[0])?.alert;
if (!alert) {
  console.error("Usage: npm run triage -- <alert id> | --file alert.json");
  process.exit(1);
}

const oneLine = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ");
  return flat.length > n ? `${flat.slice(0, n)}...` : flat;
};

function print(e: AgentEvent) {
  if (values.json) {
    console.log(JSON.stringify(e));
    return;
  }
  switch (e.type) {
    case "start":
      console.log(`Triage ${e.alert_id} with ${e.model} (prompt ${e.prompt})\n`);
      break;
    case "thinking":
      console.log(`  [thinking] ${oneLine(e.text, 300)}`);
      break;
    case "tool_call":
      console.log(`  -> ${e.name} ${JSON.stringify(e.input)}`);
      break;
    case "tool_result":
      console.log(`  <- ${e.name} (${e.ms} ms)${e.is_error ? " ERROR" : ""} ${oneLine(e.output, 160)}`);
      break;
    case "retry":
      console.log(`  [retry] ${e.reason}`);
      break;
    case "verdict":
      console.log(`\n${JSON.stringify(e.verdict, null, 2)}`);
      break;
    case "error":
      console.log(`\nERROR: ${e.message}`);
      break;
    case "done":
      console.log(`\n${e.turns} turns, ${(e.ms / 1000).toFixed(1)} s, $${e.cost_usd.toFixed(4)}`);
      break;
  }
}

const mcp = await connectToolServer();
try {
  await triageAlert(alert, { mcp, model: values.model, prompt: promptVersion, onEvent: print });
} finally {
  await mcp.close();
}
