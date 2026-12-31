import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { currentUser } from "@/lib/session";

export async function GET() {
  const userId = await currentUser();
  if (!userId) return NextResponse.json({ conversations: [], resume: null });
  const [conversations, [user]] = await Promise.all([
    query(`SELECT c.id, c.title, c.updated_at,
             (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
           FROM conversations c WHERE c.user_id = $1 ORDER BY c.updated_at DESC LIMIT 50`, [userId]),
    query(`SELECT resume_name FROM users WHERE id = $1`, [userId]),
  ]);
  return NextResponse.json({ conversations, resume: user?.resume_name ?? null });
}
