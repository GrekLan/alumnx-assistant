import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { config } from "./config";
import { query } from "./db";

const sign = (value: string) => createHmac("sha256", config.sessionSecret).update(value).digest("base64url");
const same = (a: string, b: string) => {
  const [x, y] = [a, b].map((s) => createHmac("sha256", "compare").update(s).digest());
  return timingSafeEqual(x, y);
};
const options = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/" };

/** Visitors need no login. A signed cookie links a browser to its own chats, and cannot be forged. */
export async function currentUser(): Promise<string | null> {
  const [id, signature] = ((await cookies()).get("visitor")?.value ?? "").split(".");
  return id && signature && same(signature, sign(id)) ? id : null;
}

export async function requireUser(): Promise<string> {
  const existing = await currentUser();
  const id = existing ?? randomUUID();
  await query(`INSERT INTO users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
  if (!existing) (await cookies()).set("visitor", `${id}.${sign(id)}`, { ...options, maxAge: 60 * 60 * 24 * 365 });
  return id;
}

export async function signInAdmin(password: string): Promise<boolean> {
  if (!same(password, config.adminPassword)) return false;
  const expires = String(Date.now() + 12 * 60 * 60 * 1000);
  (await cookies()).set("admin", `${expires}.${sign(`admin:${expires}`)}`, { ...options, maxAge: 12 * 60 * 60 });
  return true;
}

export async function isAdmin(): Promise<boolean> {
  const [expires, signature] = ((await cookies()).get("admin")?.value ?? "").split(".");
  return Boolean(expires && signature && Number(expires) > Date.now() && same(signature, sign(`admin:${expires}`)));
}
