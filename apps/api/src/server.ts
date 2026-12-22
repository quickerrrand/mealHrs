import fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { registerAuth } from "./plugins/auth";
import { healthRoutes } from "./routes/health";
import { discoveryRoutes } from "./routes/discovery";
import { catalogRoutes } from "./routes/catalog";
import { deliveryRoutes } from "./routes/delivery";
import { commerceRoutes } from "./routes/commerce";
import { paymentsRoutes } from "./routes/payments";
import { accountRoutes } from "./routes/account";
import { vendorRoutes } from "./routes/vendor";
import { adminRoutes } from "./routes/admin";

export { toMenuOffer } from "./routes/catalog-mappers";

export function buildServer(): FastifyInstance {
  const app = fastify({ logger: false });

  // Store raw body buffer for cryptographically verified Paystack HMAC webhooks
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body, done) => {
      (req as any).rawBody = body;
      try {
        const json = JSON.parse(body.toString("utf-8"));
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  );

  // Enable CORS for web frontend
  app.register(cors, {
    origin: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  });

  registerAuth(app);

  app.register(healthRoutes);
  app.register(discoveryRoutes);
  app.register(catalogRoutes);
  app.register(deliveryRoutes);
  app.register(commerceRoutes);
  app.register(paymentsRoutes);
  app.register(accountRoutes);
  app.register(vendorRoutes);
  app.register(adminRoutes);

  return app;
}
