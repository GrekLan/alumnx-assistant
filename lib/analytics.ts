import { query } from "./db";

/** The rating that counts: the user's own when there is one, otherwise the AI's estimate. */
const MOOD = "coalesce(m.human_feedback, m.ai_sentiment)";

export async function dashboardData(days: number) {
  const since = [new Date(Date.now() - days * 86400000).toISOString()];
  const [totals, spend, types, moods, trend, stages, recent] = await Promise.all([
    query(`SELECT count(DISTINCT conversation_id)::int AS conversations, count(*) FILTER (WHERE role = 'user')::int AS queries,
             count(*) FILTER (WHERE human_feedback IS NOT NULL)::int AS human, count(*) FILTER (WHERE human_feedback IS NULL AND ai_sentiment IS NOT NULL)::int AS ai
           FROM messages WHERE created_at >= $1`, since),
    query(`SELECT coalesce(sum(input_tokens), 0)::int AS input, coalesce(sum(output_tokens), 0)::int AS output, coalesce(sum(cost_usd), 0)::float8 AS cost FROM llm_calls WHERE created_at >= $1`, since),
    query(`SELECT question_type AS label, count(*)::int AS n FROM messages WHERE question_type IS NOT NULL AND created_at >= $1 GROUP BY 1 ORDER BY 2 DESC`, since),
    query(`SELECT ${MOOD} AS mood, CASE WHEN m.human_feedback IS NOT NULL THEN 'human' ELSE 'ai' END AS source, count(*)::int AS n
           FROM messages m WHERE ${MOOD} IS NOT NULL AND m.created_at >= $1 GROUP BY 1, 2`, since),
    query(`SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, sum(input_tokens + output_tokens)::int AS tokens, sum(cost_usd)::float8 AS cost
           FROM llm_calls WHERE created_at >= $1 GROUP BY 1 ORDER BY 1`, since),
    query(`SELECT stage, count(*)::int AS calls, sum(input_tokens)::int AS input, sum(output_tokens)::int AS output, sum(cost_usd)::float8 AS cost
           FROM llm_calls WHERE created_at >= $1 GROUP BY 1 ORDER BY cost DESC`, since),
    query(`SELECT c.id, c.title, c.updated_at,
             (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS queries,
             rating.mood, rating.source, coalesce(u.input, 0)::int AS input, coalesce(u.output, 0)::int AS output, coalesce(u.cost, 0)::float8 AS cost
           FROM conversations c
           LEFT JOIN LATERAL (SELECT ${MOOD} AS mood, CASE WHEN m.human_feedback IS NOT NULL THEN 'human' ELSE 'ai' END AS source
             FROM messages m WHERE m.conversation_id = c.id AND ${MOOD} IS NOT NULL ORDER BY (m.human_feedback IS NOT NULL) DESC, m.created_at DESC LIMIT 1) rating ON true
           LEFT JOIN LATERAL (SELECT sum(input_tokens) AS input, sum(output_tokens) AS output, sum(cost_usd) AS cost FROM llm_calls l WHERE l.conversation_id = c.id) u ON true
           WHERE c.updated_at >= $1 ORDER BY c.updated_at DESC LIMIT 50`, since),
  ]);
  return { totals: totals[0], spend: spend[0], types, moods, trend, stages, recent };
}

export async function conversationData(id: string) {
  const [[conversation], messages, usage] = await Promise.all([
    query(`SELECT id, title, summary, created_at FROM conversations WHERE id = $1`, [id]),
    query(`SELECT id, role, content, question_type, human_feedback, ai_sentiment, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at`, [id]),
    query(`SELECT query_id, stage, input_tokens, output_tokens, estimated, cost_usd::float8 AS cost FROM llm_calls WHERE conversation_id = $1 ORDER BY id`, [id]),
  ]);
  return { conversation, messages, usage };
}
