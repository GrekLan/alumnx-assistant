import { SCHEMA } from "./schema";

type Row = Record<string, any>;
interface Db {
  query(sql: string, params?: unknown[]): Promise<{ rows: Row[] }>;
  exec(sql: string): Promise<unknown>;
}

// Kept on globalThis so that hot reload in development does not open a second database.
const store = globalThis as unknown as { __db?: Promise<Db> };

async function connect(): Promise<Db> {
  let db: Db;
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 5 });
    db = { query: (sql, params) => pool.query(sql, params as any[]), exec: (sql) => pool.query(sql) };
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is not set in Vercel.");
    // No database account needed for local work: Postgres runs inside Node.
    const { PGlite } = await import("@electric-sql/pglite");
    const { vector } = await import("@electric-sql/pglite-pgvector");
    const dir = process.env.PGLITE_DIR || ".data/pg";
    if (!dir.startsWith("memory://")) (await import("node:fs")).mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir, { extensions: { vector } });
    db = { query: (sql, params) => lite.query<Row>(sql, params as any[]), exec: (sql) => lite.exec(sql) };
  }
  // Create the tables once. Two servers starting together must not both try.
  const { rows } = await db.query(`SELECT to_regclass('public.llm_calls') AS ready`);
  if (!rows[0].ready) await db.exec(SCHEMA);
  return db;
}

export async function query<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  store.__db ??= connect().catch((error) => {
    store.__db = undefined; // let the next request retry
    throw error;
  });
  return (await (await store.__db).query(sql, params)).rows as T[];
}
