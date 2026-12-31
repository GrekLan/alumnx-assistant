import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isUuid } from "@/lib/errors";
import { currentUser } from "@/lib/session";

export async function POST(request: Request) {
  const { messageId, value } = await request.json().catch(() => ({}));
  const userId = await currentUser();
  if (!userId || !isUuid(messageId) || ![null, "happy", "neutral", "not_happy"].includes(value)) {
    return NextResponse.json({ error: "Invalid feedback." }, { status: 400 });
  }
  const [row] = await query(
    `UPDATE messages m SET human_feedback = $3 FROM conversations c
     WHERE m.id = $1 AND m.role = 'assistant' AND c.id = m.conversation_id AND c.user_id = $2 RETURNING m.id`, [messageId, userId, value]);
  return row ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Message not found." }, { status: 404 });
}
