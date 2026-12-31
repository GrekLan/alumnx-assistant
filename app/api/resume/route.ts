import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { friendlyError } from "@/lib/errors";
import { assertBudget } from "@/lib/gemini";
import { tooManyResumes } from "@/lib/limits";
import { buildProfile, extractResumeText, removeContactDetails } from "@/lib/resume";
import { currentUser, requireUser } from "@/lib/session";

export const maxDuration = 60;

/** Keeps only the extracted profile. The file and its full text are dropped when this request ends. */
export async function POST(request: Request) {
  try {
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "No file was received." }, { status: 400 });
    const userId = await requireUser();
    if (await tooManyResumes(userId)) return NextResponse.json({ error: "You've uploaded several resumes. Please wait 10 minutes." }, { status: 429 });
    await assertBudget();
    const text = await extractResumeText(file.name, new Uint8Array(await file.arrayBuffer()));
    // The upload happens before the chat message exists, so its cost is logged under the visitor and moved to the reply later.
    const profile = await buildProfile(removeContactDetails(text), { queryId: userId });
    await query(`UPDATE users SET resume_profile = $2, resume_name = $3 WHERE id = $1`, [userId, JSON.stringify(profile), file.name.slice(0, 120)]);
    return NextResponse.json({ name: file.name, profile });
  } catch (error) {
    const { message, status } = friendlyError(error);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE() {
  const userId = await currentUser();
  if (userId) await query(`UPDATE users SET resume_profile = NULL, resume_name = NULL WHERE id = $1`, [userId]);
  return NextResponse.json({ ok: true });
}
