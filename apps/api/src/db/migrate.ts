import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { getDb, getUnderlyingPglite, getUnderlyingPool } from "./index";
import { encryptLegacyBankDetails } from "../services/crypto";

const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations/", import.meta.url));
const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;
// Arbitrary constant so concurrent runners (e.g. two API instances) serialize.
const LOCK_KEY = 72_610_001;

/** The subset shared by PGlite and a node-postgres PoolClient. */
interface SqlClient {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

async function withClient<T>(run: (client: SqlClient, exec: (text: string) => Promise<unknown>) => Promise<T>): Promise<T> {
  getDb(); // initialises whichever driver is configured
  const pglite = getUnderlyingPglite();
  if (pglite) return run(pglite, (text) => pglite.exec(text));
  const pool = getUnderlyingPool();
  if (!pool) throw new Error("No database driver initialised.");
  // A simple (param-less) query may hold many statements.
  const client = await pool.connect();
  try {
    return await run(client, (text) => client.query(text));
  } finally {
    client.release();
  }
}

/**
 * Applies apps/api/src/db/migrations/NNNN_name.sql in filename order, each in its own
 * transaction, recording applied names in schema_migrations. Safe to re-run.
 * Never edit an applied migration; add a new file instead.
 */
export async function runMigrations(): Promise<string[]> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => MIGRATION_FILE.test(f)).sort();
  const applied: string[] = [];

  await withClient(async (client, exec) => {
    await exec(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`,
    );

    for (const name of files) {
      const text = await readFile(`${MIGRATIONS_DIR}${name}`, "utf8");
      await exec("BEGIN");
      try {
        await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
        const done = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
        if (done.rows.length === 0) {
          await exec(text);
          await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
          applied.push(name);
        }
        await exec("COMMIT");
      } catch (err) {
        await exec("ROLLBACK");
        throw new Error(`Migration ${name} failed: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
    }
  });

  // Data steps SQL cannot do (needs the app key). Idempotent; a no-op once done.
  await encryptLegacyBankDetails();
  return applied;
}
