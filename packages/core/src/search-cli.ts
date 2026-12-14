/** Try the retrieval alone: npm run search -- "certutil downloading an exe" */
import { openKnowledgeDb } from "./db";
import { searchKnowledge } from "./search";

const query = process.argv.slice(2).join(" ");
if (!query) {
  console.error('Usage: npm run search -- "your query"');
  process.exit(1);
}
const db = await openKnowledgeDb();
for (const hit of await searchKnowledge(db, query, { k: 8 })) {
  console.log(`${hit.score.toFixed(4)}  ${hit.ref.padEnd(48)} ${hit.title}`);
}
await db.close();
