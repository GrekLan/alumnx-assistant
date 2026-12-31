import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isUuid } from "@/lib/errors";
import { currentUser } from "@/lib/session";

type Context = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ error: "Chat not found." }, { status: 404 });

export async function GET(_: Request, { params }: Context) {
  const { id } = await params;
  const userId = await currentUser();
  if (!userId || !isUuid(id)) return notFound();
  const [own] = await query(`SELECT id FROM conversations WHERE id = $1 AND user_id = $2`, [id, userId]);
  if (!own) return notFound();
  const messages = await query(
    `SELECT id, role, content, attachment, jobs, sources, human_feedback, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at`, [id]);
  return NextResponse.json({ messages });
}

export async function DELETE(_: Request, { params }: Context) {
  const { id } = await params;
  const userId = await currentUser();
  if (!userId || !isUuid(id)) return notFound();
  const [row] = await query(`DELETE FROM conversations WHERE id = $1 AND user_id = $2 RETURNING id`, [id, userId]);
  return row ? NextResponse.json({ ok: true }) : notFound();
}
