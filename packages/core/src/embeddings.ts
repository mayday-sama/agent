import { type FeatureExtractionPipeline, pipeline } from "@huggingface/transformers";

/**
 * Embeddings turn a text into a list of numbers (a vector) so that texts with
 * close meanings get close vectors. We compute them locally with a small open
 * model (BGE small, 384 dimensions): no API key, no cost, and anyone who clones
 * the repo can rebuild the index. The model (~130 MB) is downloaded from
 * Hugging Face on first use and cached.
 */
export const EMBEDDING_MODEL = "Xenova/bge-small-en-v1.5";
export const EMBEDDING_DIM = 384;

// BGE models expect this prefix on search queries (not on the indexed passages).
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

let extractor: Promise<FeatureExtractionPipeline> | undefined;

function getExtractor(): Promise<FeatureExtractionPipeline> {
  extractor ??= pipeline("feature-extraction", EMBEDDING_MODEL, { dtype: "fp32" });
  return extractor;
}

async function embed(texts: string[]): Promise<number[][]> {
  const model = await getExtractor();
  // CLS pooling + normalization: vectors have length 1, so cosine distance works directly.
  const output = await model(texts, { pooling: "cls", normalize: true });
  return output.tolist() as number[][];
}

export async function embedPassages(texts: string[], batchSize = 32): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    vectors.push(...(await embed(texts.slice(i, i + batchSize))));
  }
  return vectors;
}

export async function embedQuery(query: string): Promise<number[]> {
  const [vector] = await embed([QUERY_PREFIX + query]);
  if (!vector) throw new Error("embedding failed");
  return vector;
}

/** pgvector reads vectors written as '[0.1,0.2,...]'. */
export function toSql(vector: number[]): string {
  return `[${vector.join(",")}]`;
}
