import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import path from "node:path";
import { env } from "../env";

const { Pool } = pg;

// Both drivers share the PgDatabase query API; the result HKT differs, so call sites use the shared base.
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
let cachedDb: Db | null = null;
let underlyingPglite: PGlite | null = null;
let underlyingPool: pg.Pool | null = null;

export function getDb(): Db {
  if (cachedDb) return cachedDb;

  // Tests use in-memory PGlite, whatever DATABASE_URL says (H-10), unless a dedicated
  // TEST_DATABASE_URL is given to exercise real Postgres locking (run with --no-file-parallelism).
  const testUrl = env.NODE_ENV === "test" ? process.env.TEST_DATABASE_URL : undefined;
  const url = testUrl ?? (env.NODE_ENV !== "test" ? env.DATABASE_URL : undefined);
  if (url) {
    const pool = (underlyingPool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ...(env.DATABASE_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
    }));
    cachedDb = drizzlePg(pool, { schema });
    return cachedDb;
  }

  // H-11: never fall back to an on-disk embedded database in production.
  if (env.NODE_ENV === "production") throw new Error("DATABASE_URL is required in production.");

  // Embedded PGlite for zero-dependency local dev; tests get an isolated in-memory instance.
  if (env.NODE_ENV === "test") {
    underlyingPglite = new PGlite();
  } else {
    const dataDir = path.resolve(process.cwd(), ".pgdata");
    underlyingPglite = new PGlite(dataDir);
  }
  cachedDb = drizzlePglite(underlyingPglite, { schema });
  return cachedDb;
}

export function getUnderlyingPglite(): PGlite | null {
  return underlyingPglite;
}

export function getUnderlyingPool(): pg.Pool | null {
  return underlyingPool;
}

/** Rows of a raw `db.execute` result (both drivers return `{ rows }`); the row shape is the caller's claim. */
export function rowsOf<T>(result: unknown): T[] {
  if (typeof result !== "object" || result === null || !("rows" in result) || !Array.isArray(result.rows)) {
    throw new Error("Expected a { rows } query result.");
  }
  return result.rows as T[];
}

export * from "./schema";
