import "dotenv/config";

import { buildServer } from "./server";
import { runMigrations } from "./db/migrate";

const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST || "0.0.0.0";

async function main() {
  // Ensure database tables exist
  await runMigrations();

  const app = buildServer();

  try {
    const address = await app.listen({ port, host });
    console.log(`MealHrs API server listening on ${address}`);
    // Drain in-flight requests on deploy/stop instead of dropping them.
    process.once("SIGTERM", () => void app.close().then(() => process.exit(0)));
  } catch (err) {
    console.error("Error starting server:", err);
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error("Error starting server:", err);
  process.exit(1);
});
