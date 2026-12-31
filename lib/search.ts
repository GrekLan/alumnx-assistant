import { config } from "./config";
import { query } from "./db";
import { embed, type Trace } from "./gemini";

export interface Passage { id: number; section: string; content: string }

const POOL = 12;

/** Finds the most relevant Knowledge Base chunks by meaning and by exact words, then merges both lists. */
export async function searchKnowledgeBase(questions: string | string[], trace: Trace = {}): Promise<Passage[]> {
  const asked = [questions].flat();
  const vectors = await embed(asked, "question", trace); // one request, however many questions
  const lists = await Promise.all(asked.map((question, i) => searchOne(question, vectors[i])));
  if (lists.length === 1) return lists[0].slice(0, config.topChunks);
  // Each question keeps its own best chunks, so one topic cannot push the other out.
  const seen = new Set<number>();
  return lists.flatMap((list) => list.slice(0, lists.length === 2 ? 4 : 3)).filter((p) => !seen.has(p.id) && seen.add(p.id));
}

async function searchOne(question: string, vector: number[]): Promise<Passage[]> {
  const words = keywordQuery(question);
  const [byMeaning, byWords] = await Promise.all([
    query<Passage>(`SELECT id, section, content FROM kb_chunks ORDER BY embedding <=> $1::vector LIMIT ${POOL}`, [JSON.stringify(vector)]),
    words
      ? query<Passage>(
        `SELECT id, section, content FROM kb_chunks, to_tsquery('english', $1) q
         WHERE search @@ q ORDER BY ts_rank_cd(search, q, 1) DESC LIMIT ${POOL}`, [words])
      : [],
  ]);
  return mergeRankings([byMeaning, byWords]);
}

/** "What's the fee?" becomes "what | s | the | fee". Any word may match; Postgres drops common ones. */
export function keywordQuery(question: string): string {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 30).join(" | ");
}

/** Reciprocal rank fusion: a chunk ranked well in both lists beats one that tops a single list. */
export function mergeRankings<T extends { id: number }>(lists: T[][], k = 60): T[] {
  const scores = new Map<number, { item: T; score: number }>();
  for (const list of lists) {
    list.forEach((item, rank) => {
      const entry = scores.get(item.id) ?? { item, score: 0 };
      entry.score += 1 / (k + rank + 1);
      scores.set(item.id, entry);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).map((entry) => entry.item);
}
