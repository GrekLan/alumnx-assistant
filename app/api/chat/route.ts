import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { classifyTurn, loadContext, runAgent } from "@/lib/agent";
import { config } from "@/lib/config";
import { query } from "@/lib/db";
import { friendlyError, isUuid } from "@/lib/errors";
import { assertBudget } from "@/lib/gemini";
import { tooManyMessages } from "@/lib/limits";
import { requireUser } from "@/lib/session";

export const maxDuration = 60;

/** Sends one line of JSON per event: conversation, status (many), then message or error. */
export async function POST(request: Request) {
  let userId: string, text: string, conversationId: string, attachment: string | null;
  try {
    const body = await request.json().catch(() => ({}));
    text = typeof body.text === "string" ? body.text.trim() : "";
    attachment = typeof body.attachment === "string" ? body.attachment.slice(0, 120) : null;
    if (!text) return NextResponse.json({ error: "Please type a message." }, { status: 400 });
    if (text.length > config.maxMessageChars) return NextResponse.json({ error: `Please keep messages under ${config.maxMessageChars} characters.` }, { status: 400 });

    userId = await requireUser();
    if (await tooManyMessages(userId)) return NextResponse.json({ error: "You're sending messages quickly. Please wait a minute." }, { status: 429 });
    await assertBudget();

    if (body.conversationId) {
      if (!isUuid(body.conversationId)) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
      const [own] = await query(`UPDATE conversations SET updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id`, [body.conversationId, userId]);
      if (!own) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
      conversationId = own.id;
    } else {
      const [created] = await query(`INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING id`, [userId, text.slice(0, 60)]);
      conversationId = created.id;
    }
  } catch (error) {
    const { message, status } = friendlyError(error);
    return NextResponse.json({ error: message }, { status });
  }

  const context = await loadContext(userId, conversationId);
  await query(`INSERT INTO messages (conversation_id, role, content, attachment) VALUES ($1, 'user', $2, $3)`, [conversationId, text, attachment]);

  const queryId = randomUUID();
  // The resume was read just before this message existed. Count that cost in this reply.
  if (attachment) await query(`UPDATE llm_calls SET conversation_id = $1, query_id = $2 WHERE stage = 'read_resume' AND query_id = $3`, [conversationId, queryId, userId]);
  let finished: (ok: boolean) => void;
  const answered = new Promise<boolean>((resolve) => { finished = resolve; });
  after(async () => {
    if (await answered) await classifyTurn(conversationId, queryId).catch((e) => console.error("Classify failed:", e.message));
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: object) => { try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); } catch { /* the visitor left; still save the reply */ } };
      send({ type: "conversation", id: conversationId });
      let ok = false;
      try {
        const reply = await runAgent(text, context, { conversationId, queryId }, (status) => send({ type: "status", status }));
        const [row] = await query(
          `INSERT INTO messages (id, conversation_id, role, content, jobs, sources) VALUES ($1, $2, 'assistant', $3, $4, $5) RETURNING created_at`,
          [queryId, conversationId, reply.text, JSON.stringify(reply.jobs), JSON.stringify(reply.sources)]);
        ok = true;
        send({ type: "message", message: { id: queryId, role: "assistant", content: reply.text, jobs: reply.jobs, sources: reply.sources, created_at: row.created_at } });
      } catch (error) {
        send({ type: "error", error: friendlyError(error).message });
      } finally {
        finished(ok);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
