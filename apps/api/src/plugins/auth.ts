import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq, gt } from "drizzle-orm";
import { asVendorId } from "@mealhrs/domain";
import { authRoleSchema, type AuthRole, type AuthUser } from "@mealhrs/contracts";
import { getDb, sessionsTable, usersTable } from "../db/index";

declare module "fastify" {
  interface FastifyRequest {
    /** Signed-in user resolved from `Authorization: Bearer` or the `mh_session` cookie; null when anonymous. */
    user: AuthUser | null;
  }
}

export const SESSION_COOKIE = "mh_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export function readToken(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim() || null;
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const eqAt = part.indexOf("=");
    if (eqAt > 0 && part.slice(0, eqAt).trim() === SESSION_COOKIE) {
      try {
        return decodeURIComponent(part.slice(eqAt + 1).trim()) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function loadUser(token: string): Promise<AuthUser | null> {
  const rows = await getDb()
    .select({ user: usersTable })
    .from(sessionsTable)
    .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
    .where(and(eq(sessionsTable.tokenHash, hashToken(token)), gt(sessionsTable.expiresAt, new Date())))
    .limit(1);
  const user = (rows[0] as { user: typeof usersTable.$inferSelect } | undefined)?.user;
  if (!user || user.status !== "active") return null;
  const role = authRoleSchema.safeParse(user.role);
  if (!role.success) return null;
  return {
    id: user.id,
    role: role.data,
    vendorId: user.vendorId ? asVendorId(user.vendorId) : null,
    name: user.name,
    phone: user.phone,
  };
}

/** Decorates every request with `req.user` (null when anonymous). Register before routes. */
export function registerAuth(app: FastifyInstance) {
  app.decorateRequest("user", null);
  app.addHook("onRequest", async (req) => {
    req.user = null;
    const token = readToken(req);
    if (token) req.user = await loadUser(token);
  });
}

/** preHandler: 401 when signed out, 403 when the role is not in `roles` (any role when empty). */
export function requireUser(...roles: AuthRole[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) {
      return reply.code(401).send({ error: { code: "unauthenticated", message: "Sign in to continue." } });
    }
    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return reply.code(403).send({ error: { code: "forbidden", message: "You do not have access to this action." } });
    }
  };
}

/** Creates a 30-day session. Only sha256(token) is stored; the raw token is returned once. */
export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await getDb().insert(sessionsTable).values({ id: crypto.randomUUID(), userId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function revokeSession(token: string): Promise<void> {
  await getDb().delete(sessionsTable).where(eq(sessionsTable.tokenHash, hashToken(token)));
}
