import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { getDb } from "../db/index";
import { getPlatformStatus } from "../platform-state";

export async function healthRoutes(app: FastifyInstance) {
  app.get("/v1/health", async () => {
    const platform = await getPlatformStatus();
    return {
      status: "ok",
      service: "mealhrs-api",
      time: new Date().toISOString(),
      killswitchActive: platform.checkoutFrozen,
    };
  });

  // Liveness: the process answers. Never touches the database.
  app.get("/v1/health/live", async () => ({ status: "ok" }));

  // Readiness: the database answers.
  app.get("/v1/health/ready", async (req, reply) => {
    try {
      await getDb().execute(sql`SELECT 1`);
      return { status: "ready" };
    } catch (err) {
      req.log.error({ err }, "readiness check failed");
      return reply.code(503).send({ status: "unavailable" });
    }
  });

  // Public: lets the web app show a frozen-checkout banner (C-6).
  app.get("/v1/platform/status", async () => getPlatformStatus());
}
