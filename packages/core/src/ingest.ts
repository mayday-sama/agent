/**
 * Builds the knowledge base: npm run ingest
 *
 * Chunking choices (one chunk = one passage the agent can retrieve and cite):
 * - ATT&CK: one technique (or sub-technique) per chunk, split into ~1,200
 *   character pieces when the description is long. Each piece starts with the
 *   technique id, name and tactics, so it still makes sense alone.
 * - Sigma: one rule per chunk (title, description, tags, level, known false
 *   positives, start of the detection logic). A rule is short and self-contained.
 * - Runbooks: one "## " section per chunk, prefixed with the runbook title.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { createEmptyDb, saveSnapshot } from "./db";
import { embedPassages, toSql } from "./embeddings";
import { DATA_DIR, ROOT } from "./paths";

const RAW = resolve(ROOT, ".data/raw");
const MAX_CHARS = 1200;

export type Chunk = {
  id: string;
  source: "attack" | "sigma" | "runbook";
  ref: string;
  title: string;
  content: string;
  techniques: string[];
};

/** Splits text on paragraphs into pieces of at most `max` characters. */
export function splitText(text: string, max = MAX_CHARS): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const paragraph of text.split(/\n\s*\n/)) {
    const p = paragraph.trim();
    if (!p) continue;
    if (current && current.length + p.length + 2 > max) {
      pieces.push(current);
      current = "";
    }
    // A single paragraph longer than max is cut on sentence ends.
    if (p.length > max) {
      for (const sentence of p.split(/(?<=\.)\s+/)) {
        if (current && current.length + sentence.length + 1 > max) {
          pieces.push(current);
          current = "";
        }
        current = current ? `${current} ${sentence}` : sentence;
      }
    } else {
      current = current ? `${current}\n\n${p}` : p;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

/** Removes ATT&CK citation markers and markdown links: "(Citation: X)", "[text](url)". */
export function cleanAttackText(text: string): string {
  return text
    .replace(/\(Citation:[^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<code>|<\/code>/g, "`")
    .replace(/[ \t]+/g, " ")
    .trim();
}

type StixObject = {
  type: string;
  name?: string;
  description?: string;
  revoked?: boolean;
  x_mitre_deprecated?: boolean;
  x_mitre_detection?: string;
  x_mitre_platforms?: string[];
  kill_chain_phases?: { kill_chain_name: string; phase_name: string }[];
  external_references?: { source_name: string; external_id?: string }[];
};

async function attackChunks(): Promise<Chunk[]> {
  const bundle = JSON.parse(await readFile(join(RAW, "enterprise-attack.json"), "utf8")) as {
    objects: StixObject[];
  };
  const chunks: Chunk[] = [];
  for (const o of bundle.objects) {
    if (o.type !== "attack-pattern" || o.revoked || o.x_mitre_deprecated) continue;
    const id = o.external_references?.find((r) => r.source_name === "mitre-attack")?.external_id;
    if (!id || !o.name || !o.description) continue;
    const tactics = (o.kill_chain_phases ?? []).map((k) => k.phase_name).join(", ");
    const header = `${id} ${o.name}\nTactics: ${tactics}\nPlatforms: ${(o.x_mitre_platforms ?? []).join(", ")}`;
    const body = cleanAttackText(o.description) + (o.x_mitre_detection ? `\n\nDetection: ${cleanAttackText(o.x_mitre_detection)}` : "");
    splitText(body).forEach((piece, i) => {
      chunks.push({
        id: `attack:${id}#${i}`,
        source: "attack",
        ref: `attack:${id}`,
        title: `${id} ${o.name}`,
        content: `${header}\n\n${piece}`,
        techniques: [id],
      });
    });
  }
  return chunks;
}

async function listYaml(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile() && e.name.endsWith(".yml")).map((e) => join(e.parentPath, e.name));
}

type SigmaRule = {
  id?: string;
  title?: string;
  description?: string;
  tags?: string[];
  level?: string;
  logsource?: Record<string, string>;
  falsepositives?: string[];
  detection?: unknown;
};

async function sigmaChunks(): Promise<Chunk[]> {
  const chunks: Chunk[] = [];
  for (const file of await listYaml(join(RAW, "sigma/rules"))) {
    const rule = parseYaml(await readFile(file, "utf8")) as SigmaRule;
    if (!rule?.id || !rule.title) continue;
    const techniques = (rule.tags ?? []).filter((t) => /^attack\.t\d{4}/i.test(t)).map((t) => t.replace(/^attack\./i, "").toUpperCase());
    const detection = stringifyYaml(rule.detection ?? {}).slice(0, 600);
    const content = [
      `Sigma rule: ${rule.title}`,
      `Level: ${rule.level ?? "unknown"} | Log source: ${Object.values(rule.logsource ?? {}).join(" / ")}`,
      `ATT&CK: ${techniques.join(", ") || "none"}`,
      rule.description ?? "",
      `Known false positives: ${(rule.falsepositives ?? []).join("; ") || "none listed"}`,
      `Detection logic (start):\n${detection}`,
    ].join("\n");
    chunks.push({
      id: `sigma:${rule.id}`,
      source: "sigma",
      ref: `sigma:${rule.id}`,
      title: rule.title,
      content,
      techniques,
    });
  }
  return chunks;
}

async function runbookChunks(): Promise<Chunk[]> {
  const dir = join(DATA_DIR, "runbooks");
  const chunks: Chunk[] = [];
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".md"))) {
    const slug = basename(file, ".md");
    const text = await readFile(join(dir, file), "utf8");
    const title = text.match(/^# (.+)$/m)?.[1] ?? slug;
    for (const section of text.split(/^## /m).slice(1)) {
      const [heading = "", ...rest] = section.split("\n");
      chunks.push({
        id: `runbook:${slug}#${heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        source: "runbook",
        ref: `runbook:${slug}`,
        title: `${title} - ${heading}`,
        content: `${title}\n${heading}\n${rest.join("\n").trim()}`,
        techniques: [],
      });
    }
  }
  return chunks;
}

type PastAlert = { id: string; hostname: string; rule: string; summary: string };

async function main() {
  const started = Date.now();
  const chunks = [...(await attackChunks()), ...(await sigmaChunks()), ...(await runbookChunks())];
  const count = (s: Chunk["source"]) => chunks.filter((c) => c.source === s).length;
  console.log(`Chunks: ${chunks.length} (attack ${count("attack")}, sigma ${count("sigma")}, runbook ${count("runbook")})`);

  const db = await createEmptyDb();

  console.log("Embedding chunks locally (first run downloads the model)...");
  const vectors = await embedPassages(chunks.map((c) => `${c.title}\n${c.content}`));
  for (const [i, c] of chunks.entries()) {
    await db.query("INSERT INTO chunks (id, source, ref, title, content, techniques, embedding) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
      c.id,
      c.source,
      c.ref,
      c.title,
      c.content,
      c.techniques,
      toSql(vectors[i] ?? []),
    ]);
  }

  const pastAlerts = JSON.parse(await readFile(join(DATA_DIR, "env/past-alerts.json"), "utf8")) as PastAlert[];
  const pastVectors = await embedPassages(pastAlerts.map((a) => `${a.rule}. ${a.summary}`));
  for (const [i, a] of pastAlerts.entries()) {
    await db.query("INSERT INTO past_alerts (id, hostname, data, embedding) VALUES ($1, $2, $3, $4)", [
      a.id,
      a.hostname,
      JSON.stringify(a),
      toSql(pastVectors[i] ?? []),
    ]);
  }

  await saveSnapshot(db);
  console.log(`Saved .data/knowledge.tar.gz in ${Math.round((Date.now() - started) / 1000)} s`);
  await db.close();
}

// Run only when called as a script, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  await main();
}
