import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { Pool, type PoolClient } from "pg";
import { SUPABASE_CA } from "./ca";

export type Row = Record<string, unknown>;
export interface Q {
  <T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
}
interface Driver {
  query: Q;
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
}

/**
 * Postgres in production, an embedded Postgres (PGlite) on a developer's machine.
 * Same SQL, same schema file, so `npm run dev` needs no database account.
 */
const g = globalThis as unknown as { __firstReadDb?: Promise<Driver> };

function driver(): Promise<Driver> {
  return (g.__firstReadDb ??= process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL) : embedded());
}

async function postgres(url: string): Promise<Driver> {
  const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000, ssl: url.includes("supabase") ? { ca: SUPABASE_CA, rejectUnauthorized: true } : undefined });
  attachDatabasePool(pool);
  const wrap = (c: Pool | PoolClient): Q => async (sql, params) => (await c.query(sql, params as unknown[])).rows as never;
  return {
    query: wrap(pool),
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const out = await fn(wrap(c));
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
  };
}

async function embedded(): Promise<Driver> {
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  const [{ PGlite }, { readFile, mkdir }, path] = await Promise.all([import("@electric-sql/pglite"), import("node:fs/promises"), import("node:path")]);
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pg");
  if (dir !== "memory://") await mkdir(path.dirname(dir), { recursive: true });
  const db = new PGlite(dir);
  await db.exec(await readFile(path.join(process.cwd(), "db", "schema.sql"), "utf8"));
  return {
    query: async (sql, params) => (await db.query(sql, params as unknown[])).rows as never,
    tx: (fn) => db.transaction((t) => fn((async (sql: string, params?: unknown[]) => (await t.query(sql, params as unknown[])).rows) as Q)) as never,
  };
}

export const query: Q = async (sql, params) => (await driver()).query(sql, params);
export const tx = async <T>(fn: (q: Q) => Promise<T>): Promise<T> => (await driver()).tx(fn);

/** Insert many rows in one round trip. Table names come from our code, never from input. */
export async function insertRows(q: Q, table: string, rows: Row[], onConflict = ""): Promise<void> {
  for (let i = 0; i < rows.length; i += 200) {
    await q(`insert into first_read.${table} select * from jsonb_populate_recordset(null::first_read.${table}, $1::jsonb) ${onConflict}`, [JSON.stringify(rows.slice(i, i + 200))]);
  }
}
