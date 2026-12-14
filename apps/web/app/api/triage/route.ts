/**
 * POST /api/triage { alert, model?, prompt? }
 *
 * Runs the agent CLI in a child process and streams its events to the browser,
 * one JSON object per line (NDJSON). The agent, the MCP server and the
 * knowledge base stay out of the Next.js bundle.
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { AlertSchema } from "@soc/core/schemas";
import { ROOT } from "@/lib/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { alert?: unknown; model?: string; prompt?: string } | null;
  const parsed = AlertSchema.safeParse(body?.alert);
  if (!parsed.success) {
    return Response.json({ error: "Invalid alert", issues: parsed.error.issues }, { status: 400 });
  }
  const args = [
    `--env-file-if-exists=${resolve(ROOT, ".env")}`,
    resolve(ROOT, "node_modules/tsx/dist/cli.mjs"),
    resolve(ROOT, "packages/agent/src/cli.ts"),
    "--stdin",
    "--json",
  ];
  if (body?.model && MODELS.includes(body.model)) args.push("--model", body.model);
  if (body?.prompt && /^v\d+$/.test(body.prompt)) args.push("--prompt", body.prompt);

  const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.end(JSON.stringify(parsed.data));

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      child.stdout.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
      child.on("close", (code) => {
        if (code !== 0) {
          const message = stderr.trim().split("\n").slice(-3).join(" ") || `agent exited with code ${code}`;
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ type: "error", message })}\n`));
        }
        controller.close();
      });
    },
    cancel() {
      child.kill();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
