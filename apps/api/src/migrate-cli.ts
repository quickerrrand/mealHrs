// Release step: apply pending migrations and exit (`node dist/migrate-cli.js`).
import "dotenv/config";
import { runMigrations } from "./db/migrate";

runMigrations().then(
  (applied) => {
    console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "No pending migrations.");
    process.exit(0);
  },
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  },
);
