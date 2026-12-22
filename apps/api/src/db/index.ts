import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import * as schema from "./schema";
import path from "node:path";
import { env } from "../env";

const { Pool } = pg;

let cachedDb: any = null;
let underlyingPglite: PGlite | null = null;

export function getDb() {
  if (cachedDb) return cachedDb;

  // Tests always use in-memory PGlite, whatever DATABASE_URL says (H-10).
  if (env.DATABASE_URL && env.NODE_ENV !== "test") {
    const pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ...(env.DATABASE_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
    });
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

export * from "./schema";
