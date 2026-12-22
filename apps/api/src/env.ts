import { z } from "zod";
import { e164PhoneSchema } from "@mealhrs/contracts";

/** "1"/"true" → true, "0"/"false"/unset → false. Anything else is a config error. */
const flag = z
  .enum(["0", "1", "true", "false", ""])
  .optional()
  .transform((value) => value === "1" || value === "true");

const list = z
  .string()
  .optional()
  .transform((value) => (value ?? "").split(",").map((part) => part.trim()).filter(Boolean));

const optionalText = z
  .string()
  .optional()
  .transform((value) => (value?.trim() ? value.trim() : undefined));

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    HOST: z.string().default("0.0.0.0"),
    DATABASE_URL: optionalText,
    DATABASE_SSL: flag,
    TRUST_PROXY: flag,
    CORS_ORIGINS: list,
    WEB_ORIGIN: z.url().default("http://localhost:3000"),
    PAYMENTS_MODE: z.enum(["paystack", "simulator", "disabled"]).optional(),
    PAYSTACK_SECRET_KEY: optionalText,
    SERVICE_FEE_KOBO: z.coerce.number().int().nonnegative().default(30000),
    SMS_PROVIDER: z.enum(["termii", "none"]).default("none"),
    TERMII_API_KEY: optionalText,
    TERMII_SENDER_ID: z.string().trim().min(1).default("MealHrs"),
    AUTH_DEV_CODES: flag,
    ADMIN_PHONES: list.pipe(z.array(e164PhoneSchema)),
    FEATURE_PAYOUTS: flag,
    FEATURE_RESTRICTED_GOODS: flag,
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
    SENTRY_DSN: optionalText,
    ALLOW_DESTRUCTIVE_SEED: flag,
  })
  .transform((raw) => {
    const production = raw.NODE_ENV === "production";
    return {
      ...raw,
      PAYMENTS_MODE: raw.PAYMENTS_MODE ?? (production ? "disabled" : "simulator"),
      CORS_ORIGINS: raw.CORS_ORIGINS.length > 0 || production ? raw.CORS_ORIGINS : [raw.WEB_ORIGIN],
      LOG_LEVEL: raw.LOG_LEVEL ?? (raw.NODE_ENV === "test" ? "silent" : "info"),
    } as const;
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (env.PAYMENTS_MODE === "paystack" && !env.PAYSTACK_SECRET_KEY) {
      fail("PAYSTACK_SECRET_KEY", "is required when PAYMENTS_MODE=paystack");
    }
    if (env.SMS_PROVIDER === "termii" && !env.TERMII_API_KEY) fail("TERMII_API_KEY", "is required when SMS_PROVIDER=termii");
    if (env.NODE_ENV !== "production") return;
    if (!env.DATABASE_URL) fail("DATABASE_URL", "is required in production");
    if (env.PAYMENTS_MODE === "simulator") fail("PAYMENTS_MODE", "simulator is not allowed in production");
    if (env.AUTH_DEV_CODES) fail("AUTH_DEV_CODES", "must be off in production");
    if (env.CORS_ORIGINS.length === 0) fail("CORS_ORIGINS", "is required in production");
    if (env.ALLOW_DESTRUCTIVE_SEED) fail("ALLOW_DESTRUCTIVE_SEED", "must be off in production");
    if (env.FEATURE_PAYOUTS || env.FEATURE_RESTRICTED_GOODS) {
      fail("FEATURE_PAYOUTS", "legal-gated features stay off until counsel signs off");
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Pure: validates a source object. Throws one readable error listing every bad variable. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => `  ${issue.path.join(".") || "env"}: ${issue.message}`);
  throw new Error(`Invalid API configuration:\n${lines.join("\n")}`);
}

/** Current config. Re-read by buildServer() so tests can set process.env before building. */
export let env: Env = parseEnv(process.env);

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  env = parseEnv(source);
  return env;
}
