/** Downloads the live Knowledge Base, splits it, embeds it and stores it. Run again whenever the document changes. */
import { chunkKnowledgeBase } from "../lib/chunk";
import { config } from "../lib/config";
import { query } from "../lib/db";
import { embed } from "../lib/gemini";

const url = `https://docs.google.com/document/d/${config.kbDocId}/export?format=html`;
const response = await fetch(url);
if (!response.ok) throw new Error(`Could not download the Knowledge Base (${response.status}).`);
const chunks = chunkKnowledgeBase(await response.text());
if (chunks.length < 20) throw new Error(`Only ${chunks.length} chunks found. The document format may have changed; nothing was replaced.`);

console.table(chunks.map(({ section, tokens }) => ({ section: section.slice(0, 90), tokens })));
const vectors = await embed(chunks.map((c) => `${c.section}\n${c.content}`), "document");

// One statement, so the chat never sees a half-loaded Knowledge Base.
await query(
  `WITH gone AS (DELETE FROM kb_chunks)
   INSERT INTO kb_chunks (section, content, tokens, embedding)
   SELECT section, content, tokens, embedding::vector
   FROM jsonb_to_recordset($1::jsonb) AS t(section text, content text, tokens int, embedding text)`,
  [JSON.stringify(chunks.map((c, i) => ({ ...c, embedding: JSON.stringify(vectors[i]) })))],
);
console.log(`Stored ${chunks.length} chunks, about ${chunks.reduce((sum, c) => sum + c.tokens, 0)} tokens in total.`);
process.exit(0);
