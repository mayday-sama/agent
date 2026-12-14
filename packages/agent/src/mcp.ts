import { join } from "node:path";
import { ROOT } from "@soc/core";
import type Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/**
 * Starts our MCP server as a child process and connects to it over stdio,
 * exactly like Claude Desktop does. The agent never imports the tools
 * directly: it only knows what the server announces with tools/list.
 */
export async function connectToolServer(): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(ROOT, "node_modules/tsx/dist/cli.mjs"), join(ROOT, "packages/mcp-server/src/index.ts")],
    cwd: ROOT,
    stderr: "ignore",
  });
  const client = new Client({ name: "soc-triage-agent", version: "0.1.0" });
  await client.connect(transport);
  return client;
}

/** MCP tool definitions use JSON Schema, like the Claude API: only the field names change. */
export async function listToolsForClaude(mcp: Client): Promise<Anthropic.Beta.BetaTool[]> {
  const { tools } = await mcp.listTools();
  return tools.map((t) => ({
    name: t.name,
    description: t.description ?? "",
    input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
  }));
}

/** Calls a tool on the MCP server and returns its text output. */
export async function callTool(mcp: Client, name: string, input: unknown): Promise<{ text: string; isError: boolean }> {
  const result = await mcp.callTool({ name, arguments: input as Record<string, unknown> });
  const content = (result.content ?? []) as { type: string; text?: string }[];
  const text = content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  return { text, isError: Boolean(result.isError) };
}
