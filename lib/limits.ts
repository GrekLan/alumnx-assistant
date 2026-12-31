import { config } from "./config";
import { query } from "./db";

/** The key allows 30 requests a minute and one question uses about 4, so one visitor cannot use them all. */
export async function tooManyMessages(userId: string): Promise<boolean> {
  const [row] = await query(
    `SELECT count(*)::int AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE c.user_id = $1 AND m.role = 'user' AND m.created_at > now() - interval '1 minute'`, [userId]);
  return row.n >= config.messagesPerMinute;
}

export async function tooManyResumes(userId: string): Promise<boolean> {
  const [row] = await query(
    `SELECT count(*)::int AS n FROM llm_calls WHERE stage = 'read_resume' AND created_at > now() - interval '10 minutes'
       AND (query_id = $1 OR conversation_id IN (SELECT id FROM conversations WHERE user_id = $1))`, [userId]);
  return row.n >= 5;
}
