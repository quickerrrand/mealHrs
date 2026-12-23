import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { asVendorId } from "@mealhrs/domain";
import { authRoleSchema, otpRequestInputSchema, otpVerifyInputSchema, type AuthUser } from "@mealhrs/contracts";
import { getDb, otpCodesTable, usersTable } from "../db/index";
import { env } from "../env";
import { SESSION_COOKIE, createSession, readToken, requireUser, revokeSession } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { sendSms } from "../plugins/sms";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
/** Per-phone cap on codes issued inside one OTP_TTL_MS window (durable, DB-backed). */
export const OTP_MAX_PER_PHONE = 3;
/**
 * Per-IP cap on the OTP endpoints per minute (in-memory, see server.ts). The web server must forward the
 * browser IP in X-Forwarded-For and the API must run with TRUST_PROXY=1, or every user shares one bucket.
 */
export const AUTH_RATE_LIMIT = { max: 10, timeWindow: "1 minute" } as const;

const hashCode = (phone: string, code: string) => crypto.createHash("sha256").update(`${phone}:${code}`).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function sessionCookie(token: string, maxAgeSeconds: number) {
  const secure = env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

function toAuthUser(user: typeof usersTable.$inferSelect): AuthUser {
  return {
    id: user.id,
    role: authRoleSchema.parse(user.role),
    vendorId: user.vendorId ? asVendorId(user.vendorId) : null,
    name: user.name,
    phone: user.phone,
  };
}

export async function authRoutes(app: FastifyInstance) {
  const limited = { config: { rateLimit: AUTH_RATE_LIMIT } };

  app.post("/v1/auth/otp/request", limited, async (req, reply) => {
    const input = parseOrReply(otpRequestInputSchema, req.body, reply);
    if (!input) return reply;
    const devCodes = env.AUTH_DEV_CODES && env.NODE_ENV !== "production";
    if (env.SMS_PROVIDER === "none" && !devCodes) {
      return sendError(reply, "sign_in_unavailable", "Phone sign-in is not available right now.");
    }

    const db = getDb();
    const windowStart = new Date(Date.now() - OTP_TTL_MS);
    const recent: { count: number }[] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(otpCodesTable)
      .where(and(eq(otpCodesTable.phone, input.phone), gt(otpCodesTable.createdAt, windowStart)));
    if ((recent[0]?.count ?? 0) >= OTP_MAX_PER_PHONE) {
      return sendError(reply, "rate_limited", "Too many codes requested for this number. Try again in a few minutes.");
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    // A new code replaces any earlier unused one.
    await db
      .update(otpCodesTable)
      .set({ consumedAt: new Date() })
      .where(and(eq(otpCodesTable.phone, input.phone), isNull(otpCodesTable.consumedAt)));
    const id = crypto.randomUUID();
    await db.insert(otpCodesTable).values({
      id,
      phone: input.phone,
      codeHash: hashCode(input.phone, code),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });

    if (env.SMS_PROVIDER === "termii") {
      const sent = await sendSms(input.phone, `Your MealHrs code is ${code}. It expires in 10 minutes.`);
      if (!sent) {
        await db.update(otpCodesTable).set({ consumedAt: new Date() }).where(eq(otpCodesTable.id, id));
        req.log.warn("otp sms send failed");
        return sendError(reply, "sign_in_unavailable", "We could not send a code right now. Try again shortly.");
      }
    }
    return reply.code(202).send(devCodes ? { sent: true, devCode: code } : { sent: true });
  });

  app.post("/v1/auth/otp/verify", limited, async (req, reply) => {
    const input = parseOrReply(otpVerifyInputSchema, req.body, reply);
    if (!input) return reply;
    const db = getDb();
    const now = new Date();
    const invalid = () => sendError(reply, "validation_failed", "That code is wrong or has expired. Request a new one.");

    const rows: (typeof otpCodesTable.$inferSelect)[] = await db
      .select()
      .from(otpCodesTable)
      .where(and(eq(otpCodesTable.phone, input.phone), isNull(otpCodesTable.consumedAt), gt(otpCodesTable.expiresAt, now)))
      .orderBy(desc(otpCodesTable.createdAt))
      .limit(1);
    const otp = rows[0];
    if (!otp) return invalid();

    if (!sameHash(otp.codeHash, hashCode(input.phone, input.code))) {
      // Atomic increment; the code is burned on the last allowed attempt.
      const bumped: { attempts: number }[] = await db
        .update(otpCodesTable)
        .set({ attempts: sql`${otpCodesTable.attempts} + 1` })
        .where(and(eq(otpCodesTable.id, otp.id), lt(otpCodesTable.attempts, OTP_MAX_ATTEMPTS)))
        .returning({ attempts: otpCodesTable.attempts });
      if ((bumped[0]?.attempts ?? OTP_MAX_ATTEMPTS) >= OTP_MAX_ATTEMPTS) {
        await db.update(otpCodesTable).set({ consumedAt: now }).where(eq(otpCodesTable.id, otp.id));
      }
      return invalid();
    }

    // Single use: only one concurrent verify can consume the row.
    const consumed: { id: string }[] = await db
      .update(otpCodesTable)
      .set({ consumedAt: now })
      .where(and(eq(otpCodesTable.id, otp.id), isNull(otpCodesTable.consumedAt), lt(otpCodesTable.attempts, OTP_MAX_ATTEMPTS)))
      .returning({ id: otpCodesTable.id });
    if (consumed.length === 0) return invalid();

    const isAdminPhone = env.ADMIN_PHONES.includes(input.phone);
    const existing: (typeof usersTable.$inferSelect)[] = await db.select().from(usersTable).where(eq(usersTable.phone, input.phone)).limit(1);
    let user = existing[0];
    if (!user) {
      const created: (typeof usersTable.$inferSelect)[] = await db
        .insert(usersTable)
        .values({
          id: crypto.randomUUID(),
          name: input.name ?? "MealHrs customer",
          phone: input.phone,
          role: isAdminPhone ? "admin" : "customer",
          status: "active",
        })
        .returning();
      user = created[0];
    } else if (isAdminPhone && user.role !== "admin") {
      const promoted: (typeof usersTable.$inferSelect)[] = await db
        .update(usersTable)
        .set({ role: "admin" })
        .where(eq(usersTable.id, user.id))
        .returning();
      user = promoted[0];
    }
    if (!user) return sendError(reply, "internal", "Something went wrong. Try again.");
    if (user.status !== "active") return sendError(reply, "forbidden", "This account is restricted. Contact support.");

    const session = await createSession(user.id);
    const maxAge = Math.floor((session.expiresAt.getTime() - Date.now()) / 1000);
    reply.header("set-cookie", sessionCookie(session.token, maxAge));
    return { user: toAuthUser(user), sessionToken: session.token, expiresAt: session.expiresAt.toISOString() };
  });

  app.post("/v1/auth/logout", async (req, reply: FastifyReply) => {
    const token = readToken(req);
    if (token) await revokeSession(token);
    reply.header("set-cookie", sessionCookie("", 0));
    return reply.code(204).send();
  });

  app.get("/v1/auth/me", { preHandler: requireUser() }, async (req) => ({ user: req.user }));
}
