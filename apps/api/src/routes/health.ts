import type { FastifyInstance } from "fastify";
import { platformKillswitch } from "../platform-state";

export async function healthRoutes(app: FastifyInstance) {
  // Health check
  app.get("/v1/health", async () => {
    return {
      status: "ok",
      service: "mealhrs-api",
      time: new Date().toISOString(),
      killswitchActive: platformKillswitch.killswitchActive,
    };
  });
}
