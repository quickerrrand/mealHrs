import fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { loadEnv } from "./env";
import { registerAuth } from "./plugins/auth";
import { registerErrorHandlers } from "./plugins/errors";
import { healthRoutes } from "./routes/health";
import { authRoutes } from "./routes/auth";
import { discoveryRoutes } from "./routes/discovery";
import { catalogRoutes } from "./routes/catalog";
import { deliveryRoutes } from "./routes/delivery";
import { commerceRoutes } from "./routes/commerce";
import { paymentsRoutes } from "./routes/payments";
import { accountRoutes } from "./routes/account";
import { vendorRoutes } from "./routes/vendor";
import { adminRoutes } from "./routes/admin";
import { adminMoneyRoutes } from "./routes/admin-money";
import { vendorCatalogRoutes } from "./routes/vendor-catalog";
import { onboardingRoutes } from "./routes/onboarding";
import { reviewRoutes } from "./routes/reviews";
import { supportRoutes } from "./routes/support";
import { socialRoutes } from "./routes/social";
import { notificationsRoutes } from "./routes/notifications";
import { payoutsRoutes } from "./routes/payouts";
import { postRoutes } from "./routes/posts";
import { weeklyPlanRoutes } from "./routes/weekly-plans";

export { toMenuOffer } from "./routes/catalog-mappers";

declare module "fastify" {
  interface FastifyRequest {
    /** Raw JSON body bytes, kept for webhook HMAC verification. */
    rawBody?: Buffer;
  }
}

/** Never logged: credentials, signatures and customer PII (H-9). */
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-paystack-signature"]',
  'res.headers["set-cookie"]',
  ...["phone", "email", "address", "deliveryAddress", "customerPhone", "customerEmail", "line1", "code", "devCode"].flatMap(
    (key) => [key, `*.${key}`],
  ),
];

export function buildServer(): FastifyInstance {
  // Validates config every build so tests can change process.env first (M-3).
  const env = loadEnv();
  const app = fastify({
    logger: { level: env.LOG_LEVEL, redact: { paths: REDACT_PATHS, censor: "[redacted]" } },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1024 * 1024,
  });

  // Store raw body buffer for cryptographically verified Paystack HMAC webhooks
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    const raw = body as Buffer;
    req.rawBody = raw;
    if (raw.length === 0) return done(null, undefined);
    try {
      done(null, JSON.parse(raw.toString("utf-8")));
    } catch {
      done(Object.assign(new Error("Request body is not valid JSON."), { statusCode: 400 }), undefined);
    }
  });

  registerErrorHandlers(app);
  app.register(helmet);
  app.register(cors, {
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : false,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  });
  // shortcut: in-memory buckets are per instance; use the redis store when running more than one API instance.
  app.register(rateLimit, { global: true, max: 600, timeWindow: "1 minute" });

  registerAuth(app);

  app.register(healthRoutes);
  app.register(authRoutes);
  app.register(discoveryRoutes);
  app.register(catalogRoutes);
  app.register(deliveryRoutes);
  app.register(commerceRoutes);
  app.register(paymentsRoutes);
  app.register(accountRoutes);
  app.register(vendorRoutes);
  app.register(adminRoutes);
  app.register(adminMoneyRoutes);
  app.register(vendorCatalogRoutes);
  app.register(onboardingRoutes);
  app.register(reviewRoutes);
  app.register(supportRoutes);
  app.register(socialRoutes);
  app.register(notificationsRoutes);
  app.register(payoutsRoutes);
  app.register(postRoutes);
  app.register(weeklyPlanRoutes);

  return app;
}
