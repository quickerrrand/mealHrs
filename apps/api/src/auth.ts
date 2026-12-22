import crypto from "node:crypto";
import { promisify } from "node:util";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { and, eq, gt } from "drizzle-orm";
import { getDb, sessionsTable, usersTable } from "./db/index";

const scrypt = promisify(crypto.scrypt);
const cookieName = "mealhrs_session";
const lifetime = 7 * 24 * 60 * 60 * 1000;
type User = typeof usersTable.$inferSelect;
const publicUser = (user: User) => ({ id: user.id, name: user.name, email: user.email, role: user.role, status: user.status });
const error = (code: string, message: string) => ({ error: { code, message } });
const digest = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const cookie = (token: string, age: number) => `${cookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
const tokenFrom = (req: FastifyRequest) => req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);

export async function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64) as Buffer;
  return `scrypt:${salt}:${hash.toString("hex")}`;
}
async function matches(password: string, stored: string | null) {
  if (!stored) return false;
  const [scheme, salt, hex] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hex || !/^[a-f0-9]{128}$/.test(hex)) return false;
  const actual = await scrypt(password, salt, 64) as Buffer;
  return crypto.timingSafeEqual(actual, Buffer.from(hex, "hex"));
}
async function issue(reply: FastifyReply, user: User) {
  const token = crypto.randomBytes(32).toString("hex");
  await getDb().insert(sessionsTable).values({ tokenHash: digest(token), userId: user.id, expiresAt: new Date(Date.now() + lifetime) });
  reply.header("Set-Cookie", cookie(token, lifetime / 1000));
  return { user: publicUser(user) };
}
export async function currentUser(req: FastifyRequest): Promise<User | null> {
  const token = tokenFrom(req);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const sessions = await getDb().select().from(sessionsTable).where(and(eq(sessionsTable.tokenHash, digest(token)), gt(sessionsTable.expiresAt, new Date())));
  if (!sessions[0]) return null;
  const users = await getDb().select().from(usersTable).where(eq(usersTable.id, sessions[0].userId));
  return users[0]?.status === "active" ? users[0] : null;
}
export function registerAuth(app: FastifyInstance) {
  const attempts = new Map<string, { count: number; reset: number }>();
  function limited(req: FastifyRequest, reply: FastifyReply) {
    const key = req.ip;
    const now = Date.now();
    const slot = attempts.get(key);
    const next = !slot || slot.reset < now ? { count: 1, reset: now + 15 * 60_000 } : { count: slot.count + 1, reset: slot.reset };
    attempts.set(key, next);
    if (next.count > 20) { reply.code(429).send(error("rate_limited", "Too many attempts. Try again later.")); return true; }
    return false;
  }
  app.post("/v1/auth/register", async (req, reply) => {
    if (limited(req, reply)) return;
    const body = req.body as Record<string, unknown> | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body?.password;
    if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== "string" || password.length < 12 || password.length > 256 || Object.keys(body ?? {}).some((key) => !["name", "email", "password"].includes(key))) return reply.code(400).send(error("invalid_input", "Provide a name, valid email, and password of 12 to 256 characters."));
    const existing = await getDb().select().from(usersTable).where(eq(usersTable.email, email));
    if (existing.length) return reply.code(409).send(error("email_taken", "An account with this email already exists."));
    const user = { id: crypto.randomUUID(), name, email, passwordHash: await hashPassword(password), role: "customer", status: "active" };
    try { await getDb().insert(usersTable).values(user); }
    catch (cause) { if (String(cause).includes("unique")) return reply.code(409).send(error("email_taken", "An account with this email already exists.")); throw cause; }
    const created = (await getDb().select().from(usersTable).where(eq(usersTable.id, user.id)))[0];
    reply.code(201);
    return issue(reply, created);
  });
  app.post("/v1/auth/login", async (req, reply) => {
    if (limited(req, reply)) return;
    const body = req.body as Record<string, unknown> | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body?.password;
    if (!email || email.length > 254 || typeof password !== "string" || password.length > 256) return reply.code(400).send(error("invalid_input", "Provide email and password."));
    const user = (await getDb().select().from(usersTable).where(eq(usersTable.email, email)))[0];
    if (!user || user.status !== "active" || !(await matches(password, user.passwordHash))) return reply.code(401).send(error("invalid_credentials", "Invalid email or password."));
    return issue(reply, user);
  });
  app.get("/v1/auth/me", async (req, reply) => {
    const user = await currentUser(req);
    return user ? { user: publicUser(user) } : reply.code(401).send(error("unauthorized", "Sign in required."));
  });
  app.post("/v1/auth/logout", async (req, reply) => {
    const token = tokenFrom(req);
    if (token && /^[a-f0-9]{64}$/.test(token)) await getDb().delete(sessionsTable).where(eq(sessionsTable.tokenHash, digest(token)));
    reply.header("Set-Cookie", cookie("", 0));
    return reply.code(204).send();
  });
  app.addHook("preHandler", async (req, reply) => {
    const path = req.url.split("?")[0] ?? "";
    const role = path.startsWith("/v1/admin/") ? "admin" : path.startsWith("/v1/vendor/") ? "vendor" : path.startsWith("/v1/account/") || path === "/v1/cart" || path.startsWith("/v1/orders") || (path.startsWith("/v1/payments/") && !path.endsWith("/webhook")) ? "customer" : null;
    if (!role) return;
    const user = await currentUser(req);
    if (!user) return reply.code(401).send(error("unauthorized", "Sign in required."));
    if (user.role !== role) return reply.code(403).send(error("forbidden", "Access denied."));
  });
}
