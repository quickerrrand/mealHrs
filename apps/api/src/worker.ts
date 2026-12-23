import "dotenv/config";
import { pathToFileURL } from "node:url";
import { env } from "./env";
import { getUnderlyingPool } from "./db/index";
import { reportError } from "./observability";
import { expirePendingCheckouts, timeoutUnacceptedOrders } from "./services/expiry";
import { runDailyReconcile } from "./services/reconcile";
import { processOutbox } from "./services/refunds";

/**
 * EG-1 background worker. Each job is an exported, tested function; this loop only schedules them.
 * Outbox processing also fans out notifications (EG-16). Several workers may run: every job is claim-safe.
 */
export const JOBS: Readonly<Record<string, () => Promise<unknown>>> = {
  outbox: () => processOutbox(),
  expirePendingCheckouts: () => expirePendingCheckouts(),
  timeoutUnacceptedOrders: () => timeoutUnacceptedOrders(),
  reconcile: () => runDailyReconcile(),
};

/** Runs every job once; one failing job never stops the others. */
export async function runWorkerTick(jobs: Readonly<Record<string, () => Promise<unknown>>> = JOBS): Promise<Record<string, unknown>> {
  const results: Record<string, unknown> = {};
  for (const [name, job] of Object.entries(jobs)) {
    try {
      results[name] = await job();
    } catch (err) {
      results[name] = { error: err instanceof Error ? err.message : "unknown error" };
      reportError(err, { job: name });
      console.error(JSON.stringify({ level: "error", job: name, msg: "worker job failed", err: results[name] }));
    }
  }
  return results;
}

async function main() {
  // Embedded PGlite is single-process, so the worker cannot share it with the API.
  if (!env.DATABASE_URL) {
    console.error("The worker needs DATABASE_URL (Postgres).");
    process.exit(1);
  }
  const stop = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => stop.abort());
  console.log(JSON.stringify({ level: "info", msg: "worker started", intervalMs: env.WORKER_INTERVAL_MS }));

  while (!stop.signal.aborted) {
    await runWorkerTick();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, env.WORKER_INTERVAL_MS);
      stop.signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
    });
  }
  // Finish the in-flight tick (above), then close the pool so Postgres sees a clean disconnect.
  await getUnderlyingPool()?.end();
  console.log(JSON.stringify({ level: "info", msg: "worker stopped" }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    reportError(err, { job: "worker" });
    console.error(err);
    process.exit(1);
  });
}
