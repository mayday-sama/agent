import type { PGlite } from "@electric-sql/pglite";
import { embedQuery, toSql } from "./embeddings";

export type SearchHit = {
  id: string;
  ref: string;
  source: "attack" | "sigma" | "runbook";
  title: string;
  content: string;
  score: number;
};

export type SearchOptions = {
  k?: number;
  sources?: SearchHit["source"][];
};

/** Turns free text into an OR query for Postgres full-text search. */
export function toOrTsQuery(text: string): string {
  const words = text
    .toLowerCase()
    .match(/[a-z0-9_.-]{2,}/g)
    ?.map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((w) => w.length > 1);
  return [...new Set(words ?? [])].slice(0, 30).join(" | ");
}

/**
 * Hybrid search: vector similarity (meaning) + full-text search (exact words
 * such as "certutil", "vssadmin" or "T1059"), merged with Reciprocal Rank
 * Fusion. RRF only uses each hit's rank in each list: score = sum of
 * 1 / (60 + rank). No need to make cosine distances and text ranks comparable.
 */
export async function searchKnowledge(db: PGlite, query: string, options: SearchOptions = {}): Promise<SearchHit[]> {
  const k = options.k ?? 6;
  const sources = options.sources?.length ? options.sources : ["attack", "sigma", "runbook"];
  const vector = toSql(await embedQuery(query));
  const tsQuery = toOrTsQuery(query);

  const { rows } = await db.query<SearchHit>(
    `
    WITH vec AS (
      SELECT id, row_number() OVER (ORDER BY embedding <=> $1::vector) AS rank
      FROM chunks WHERE source = ANY($3)
      ORDER BY embedding <=> $1::vector LIMIT 40
    ),
    fts AS (
      SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, q) DESC) AS rank
      FROM chunks, to_tsquery('english', $2) q
      WHERE $2 <> '' AND source = ANY($3) AND tsv @@ q
      ORDER BY ts_rank_cd(tsv, q) DESC LIMIT 40
    )
    SELECT c.id, c.ref, c.source, c.title, c.content,
           COALESCE(1.0 / (60 + vec.rank), 0) + COALESCE(1.0 / (60 + fts.rank), 0) AS score
    FROM chunks c
    LEFT JOIN vec ON vec.id = c.id
    LEFT JOIN fts ON fts.id = c.id
    WHERE vec.id IS NOT NULL OR fts.id IS NOT NULL
    ORDER BY score DESC
    LIMIT $4
    `,
    [vector, tsQuery, sources, k],
  );
  return rows.map((r) => ({ ...r, score: Number(r.score) }));
}

/** Direct lookup of an ATT&CK technique by id, e.g. T1059.001. */
export async function getTechnique(db: PGlite, id: string): Promise<SearchHit[]> {
  const { rows } = await db.query<SearchHit>(
    "SELECT id, ref, source, title, content, 1 AS score FROM chunks WHERE ref = $1 ORDER BY id",
    [`attack:${id.toUpperCase()}`],
  );
  return rows;
}
