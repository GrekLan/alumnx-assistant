import { NextResponse } from "next/server";
import { friendlyError } from "@/lib/errors";
import { signInAdmin } from "@/lib/session";

export async function POST(request: Request) {
  try {
    const { password } = await request.json().catch(() => ({}));
    await new Promise((resolve) => setTimeout(resolve, 600)); // slows password guessing
    if (typeof password === "string" && (await signInAdmin(password))) return NextResponse.json({ ok: true });
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  } catch (error) {
    const { message, status } = friendlyError(error);
    return NextResponse.json({ error: message }, { status });
  }
}
