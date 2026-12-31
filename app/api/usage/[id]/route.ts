import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { query } from "@/lib/db";
import { isUuid } from "@/lib/errors";
import { currentUser } from "@/lib/session";

/** Token use and cost of one reply, step by step, plus the total of its chat. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUser();
  if (!userId || !isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const [own] = await query(`SELECT c.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = $1 AND c.user_id = $2`, [id, userId]);
  if (!own) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const [steps, [chat]] = await Promise.all([
    query(`SELECT stage, model, input_tokens, output_tokens, estimated, cost_usd FROM llm_calls WHERE query_id = $1 ORDER BY id`, [id]),
    query(`SELECT coalesce(sum(input_tokens), 0)::int AS input, coalesce(sum(output_tokens), 0)::int AS output, coalesce(sum(cost_usd), 0)::float8 AS cost
           FROM llm_calls WHERE conversation_id = $1`, [own.id]),
  ]);
  return NextResponse.json({ steps, chat, inrPerUsd: config.inrPerUsd });
}
