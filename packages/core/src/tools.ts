/**
 * The investigation tools, as plain functions. The MCP server exposes them to
 * any MCP client (our agent, Claude Desktop, Claude Code). Keeping them here,
 * without any MCP code, makes them easy to test.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { embedQuery, toSql } from "./embeddings";
import { DATA_DIR, ROOT } from "./paths";
import type { Severity } from "./schemas";
import { getTechnique, type SearchHit, searchKnowledge } from "./search";

export const CASES_LOG = resolve(ROOT, ".data/cases.jsonl");

type Host = { hostname: string; [key: string]: unknown };
type IpInfo = { verdict: string; score: number; tags: string[]; note: string; [key: string]: unknown };

let hosts: Host[] | undefined;
let reputation: Record<string, IpInfo> | undefined;

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(join(DATA_DIR, file), "utf8")) as T;
}

const PRIVATE_IP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/;

export async function lookupIp(ip: string) {
  reputation ??= await readJson<Record<string, IpInfo>>("env/ip-reputation.json");
  const info = reputation[ip.trim()];
  if (info) return { ip, ...info };
  if (PRIVATE_IP.test(ip)) return { ip, verdict: "internal", note: "Private address inside the company network" };
  return { ip, verdict: "unknown", note: "No threat intelligence on this IP" };
}

export async function hostHistory(db: PGlite, hostname: string) {
  hosts ??= await readJson<Host[]>("env/hosts.json");
  const asset = hosts.find((h) => h.hostname.toLowerCase() === hostname.trim().toLowerCase());
  const { rows } = await db.query<{ data: unknown }>(
    "SELECT data FROM past_alerts WHERE lower(hostname) = lower($1) ORDER BY data->>'date' DESC LIMIT 10",
    [hostname.trim()],
  );
  return {
    hostname,
    asset: asset ?? "Unknown host: not in the asset inventory",
    past_alerts: rows.map((r) => r.data),
  };
}

/** Closed alerts whose description is close in meaning to the given text. */
export async function similarAlerts(db: PGlite, description: string, k = 5) {
  const vector = toSql(await embedQuery(description));
  const { rows } = await db.query<{ data: unknown; distance: number }>(
    "SELECT data, embedding <=> $1::vector AS distance FROM past_alerts ORDER BY distance LIMIT $2",
    [vector, k],
  );
  return rows.map((r) => ({ ...(r.data as object), similarity: Number((1 - Number(r.distance)).toFixed(3)) }));
}

export async function searchTool(db: PGlite, query: string, sources?: SearchHit["source"][]) {
  // Exact technique ids in the query get their ATT&CK entry first.
  const ids = query.toUpperCase().match(/\bT\d{4}(?:\.\d{3})?\b/g) ?? [];
  const direct = (await Promise.all(ids.map((id) => getTechnique(db, id)))).flat().slice(0, 2);
  const hits = await searchKnowledge(db, query, { k: 6, sources });
  const seen = new Set<string>();
  return [...direct, ...hits]
    .filter((h) => !seen.has(h.id) && seen.add(h.id))
    .slice(0, 6)
    .map((h) => ({ ref: h.ref, title: h.title, content: h.content }));
}

export type NewCase = { title: string; severity: Severity; summary: string; alert_id?: string };

export async function createCase(db: PGlite, input: NewCase) {
  const id = `CASE-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  await db.query("INSERT INTO cases (id, alert_id, title, severity, summary) VALUES ($1, $2, $3, $4, $5)", [
    id,
    input.alert_id ?? null,
    input.title,
    input.severity,
    input.summary,
  ]);
  // The in-memory database is lost when the process stops: keep a log on disk too.
  await mkdir(dirname(CASES_LOG), { recursive: true });
  await appendFile(CASES_LOG, `${JSON.stringify({ id, ...input, created_at: new Date().toISOString() })}\n`);
  return { case_id: id, status: "open" };
}
