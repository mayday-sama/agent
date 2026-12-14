#!/usr/bin/env -S npx tsx
/**
 * MCP server exposing the SOC investigation tools over stdio.
 *
 * MCP (Model Context Protocol) is a standard way to give tools to an LLM
 * client. The same server is used by our agent and can be added to Claude
 * Desktop or Claude Code without changing a line.
 *
 * stdout carries the protocol messages: logs must go to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCase, hostHistory, lookupIp, openKnowledgeDb, Severity, searchTool, similarAlerts } from "@soc/core";
import { z } from "zod";

const db = openKnowledgeDb();

const server = new McpServer({ name: "soc-triage-tools", version: "0.1.0" });

/** MCP tools return content blocks; we send JSON as text. */
function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

server.registerTool(
  "search_knowledge",
  {
    title: "Search the security knowledge base",
    description:
      "Hybrid search (semantic + keyword) over MITRE ATT&CK techniques, Sigma detection rules and the team's response runbooks. " +
      "Use short, specific queries describing the behavior (e.g. 'certutil downloading an executable', 'lsass memory dump'). " +
      "Each result has a `ref` to cite in the verdict sources.",
    inputSchema: {
      query: z.string().describe("What to look for, in English"),
      sources: z
        .array(z.enum(["attack", "sigma", "runbook"]))
        .optional()
        .describe("Restrict to some sources. Default: all"),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ query, sources }) => json(await searchTool(await db, query, sources)),
);

server.registerTool(
  "lookup_ip",
  {
    title: "IP reputation",
    description:
      "Threat intelligence on an IP address: verdict (malicious, suspicious, benign, internal, unknown), score, tags and a note.",
    inputSchema: { ip: z.string().describe("IPv4 address") },
    annotations: { readOnlyHint: true },
  },
  async ({ ip }) => json(await lookupIp(ip)),
);

server.registerTool(
  "host_history",
  {
    title: "Host context and history",
    description:
      "Asset inventory entry for a host (owner, role, criticality, what is normal on it) and its last alerts closed by analysts with their verdicts. " +
      "Useful to recognize recurring benign activity.",
    inputSchema: { hostname: z.string() },
    annotations: { readOnlyHint: true },
  },
  async ({ hostname }) => json(await hostHistory(await db, hostname)),
);

server.registerTool(
  "similar_alerts",
  {
    title: "Similar past alerts",
    description:
      "Past alerts, on any host, whose description is closest in meaning to the given text, with the analyst verdict. " +
      "Pass a one-sentence description of the activity.",
    inputSchema: { description: z.string() },
    annotations: { readOnlyHint: true },
  },
  async ({ description }) => json(await similarAlerts(await db, description)),
);

server.registerTool(
  "create_case",
  {
    title: "Open an incident case",
    description:
      "Opens a case for the incident response team. Only for true positives that need a human response (high or critical severity). " +
      "Returns the case id to report in the verdict.",
    inputSchema: {
      title: z.string().describe("Short title, e.g. 'Credential dumping on SRV-DC-01'"),
      severity: Severity,
      summary: z.string().describe("What happened and why it matters, in 2-4 sentences"),
      alert_id: z.string().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async (input) => json(await createCase(await db, input)),
);

await server.connect(new StdioServerTransport());
console.error("soc-triage-tools MCP server ready on stdio");
