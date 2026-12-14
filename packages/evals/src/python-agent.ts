/**
 * Runs the Python agent (python/soc_agent) on one alert, for `npm run eval -- --engine python`.
 * The Python CLI prints the same NDJSON events as the TypeScript agent; they are
 * turned back into a TriageResult so both agents go through the same scorers.
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import type { AgentEvent, ToolCall, TriageResult } from "@soc/agent";
import { emptyUsage } from "@soc/agent";
import { ROOT } from "@soc/core";
import type { Alert } from "@soc/core/schemas";

export function triageWithPython(alert: Alert, model: string, prompt: string): Promise<TriageResult> {
  return new Promise((resolve) => {
    const child = spawn(
      "uv",
      ["run", "--quiet", "python", "-m", "soc_agent.cli", "--stdin", "--json", "--model", model, "--prompt", prompt],
      { cwd: join(ROOT, "python"), stdio: ["pipe", "pipe", "pipe"] },
    );
    child.stdin.end(JSON.stringify(alert));

    const result: TriageResult = { verdict: null, error: null, toolCalls: [], usage: emptyUsage(), cost_usd: 0, ms: 0, turns: 0 };
    const pending = new Map<string, { name: string; input: unknown }>();
    let buffer = "";
    let stderr = "";

    const handle = (event: AgentEvent) => {
      if (event.type === "tool_call") pending.set(event.id, { name: event.name, input: event.input });
      if (event.type === "tool_result") {
        const call = pending.get(event.id);
        const toolCall: ToolCall = { name: event.name, input: call?.input, output: event.output, is_error: event.is_error };
        result.toolCalls.push(toolCall);
      }
      if (event.type === "verdict") result.verdict = event.verdict;
      if (event.type === "error") result.error = event.message;
      if (event.type === "done") Object.assign(result, { usage: event.usage, cost_usd: event.cost_usd, ms: event.ms, turns: event.turns });
    };

    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) handle(JSON.parse(line) as AgentEvent);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (err) => resolve({ ...result, error: `Could not start the Python agent: ${err.message}` }));
    child.on("close", (code) => {
      if (code !== 0 && !result.error) result.error = `Python agent exited with code ${code}: ${stderr.trim().split("\n").at(-1) ?? ""}`;
      resolve(result);
    });
  });
}
