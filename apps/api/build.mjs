// Emits dist/ for `node dist/main.js` (EG-13). npm dependencies stay external (PGlite loads
// wasm next to its module); the TS-source workspace packages (@mealhrs/*) are bundled in.
import { build } from "esbuild";
import { cp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith("@mealhrs/"));
// worker.ts is optional until the worker lands; migrate-cli.ts is the release-step migrator.
const entryPoints = ["src/main.ts", "src/worker.ts", "src/migrate-cli.ts"].filter((file) => existsSync(file));

await rm("dist", { recursive: true, force: true });
await build({
  entryPoints,
  outdir: "dist",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  external,
  logLevel: "info",
});
// migrate.ts reads ./migrations relative to its module, which is dist/main.js after bundling.
await cp("src/db/migrations", "dist/migrations", { recursive: true });
