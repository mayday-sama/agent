import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { EMBEDDING_DIM } from "./embeddings";
import { ROOT } from "./paths";

/**
 * The knowledge base is a real Postgres with the pgvector extension, run in
 * process by PGlite (Postgres compiled to WebAssembly). No Docker needed.
 *
 * `npm run ingest` builds it once and saves a snapshot to .data/knowledge.tar.gz.
 * Each process (MCP server, tests) then loads the snapshot in memory: several
 * processes can read it at the same time without sharing files.
 */
export const SNAPSHOT_PATH = resolve(ROOT, ".data/knowledge.tar.gz");

export const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;

-- One row per retrievable passage: ATT&CK technique, Sigma rule or runbook section.
CREATE TABLE IF NOT EXISTS chunks (
  id        TEXT PRIMARY KEY,           -- e.g. attack:T1059.001#0, sigma:<uuid>, runbook:phishing#triage
  source    TEXT NOT NULL,              -- attack | sigma | runbook
  ref       TEXT NOT NULL,              -- what the agent cites: attack:T1059.001, sigma:<uuid>, runbook:phishing
  title     TEXT NOT NULL,
  content   TEXT NOT NULL,
  techniques TEXT[] NOT NULL DEFAULT '{}',
  embedding vector(${EMBEDDING_DIM}) NOT NULL,
  -- Full-text index for keyword search (exact names like "certutil" or "T1059").
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || content)) STORED
);
CREATE INDEX IF NOT EXISTS chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (tsv);

-- Alerts closed by analysts in the past (fictional), used by similar_alerts.
CREATE TABLE IF NOT EXISTS past_alerts (
  id        TEXT PRIMARY KEY,
  hostname  TEXT NOT NULL,
  data      JSONB NOT NULL,
  embedding vector(${EMBEDDING_DIM}) NOT NULL
);

-- Cases opened by the agent (the "dossier" of an incident response platform).
CREATE TABLE IF NOT EXISTS cases (
  id         TEXT PRIMARY KEY,
  alert_id   TEXT,
  title      TEXT NOT NULL,
  severity   TEXT NOT NULL,
  summary    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

export async function createEmptyDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(SCHEMA);
  return db;
}

export async function saveSnapshot(db: PGlite): Promise<void> {
  const dump = await db.dumpDataDir("gzip");
  await mkdir(dirname(SNAPSHOT_PATH), { recursive: true });
  await writeFile(SNAPSHOT_PATH, Buffer.from(await dump.arrayBuffer()));
}

export async function openKnowledgeDb(): Promise<PGlite> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await readFile(SNAPSHOT_PATH));
  } catch {
    throw new Error(`No knowledge base at ${SNAPSHOT_PATH}. Run: npm run data:fetch && npm run ingest`);
  }
  const db = new PGlite({ extensions: { vector }, loadDataDir: new Blob([bytes]) });
  await db.waitReady;
  return db;
}
