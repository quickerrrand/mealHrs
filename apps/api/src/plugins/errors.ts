import type { FastifyError, FastifyInstance, FastifyReply } from "fastify";
import type { z } from "zod";
import { apiErrorStatus, type ApiErrorCode, type Issue } from "@mealhrs/contracts";
import { reportError } from "../observability";

/** Sends the contract error shape `{ error: { code, message, issues? } }` with the mapped status. */
export function sendError(reply: FastifyReply, code: ApiErrorCode, message: string, issues?: Issue[]) {
  return reply.code(apiErrorStatus[code]).send({ error: { code, message, ...(issues ? { issues } : {}) } });
}

/**
 * zod safeParse at the trust boundary. Returns the parsed value, or sends 400 validation_failed
 * and returns undefined (the handler should `return reply` / stop).
 */
export function parseOrReply<S extends z.ZodType>(schema: S, value: unknown, reply: FastifyReply): z.infer<S> | undefined {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const first = result.error.issues[0];
  const where = first?.path.length ? `${first.path.join(".")}: ` : "";
  sendError(reply, "validation_failed", `${where}${first?.message ?? "Invalid request."}`);
  return undefined;
}

/** Generic error and 404 handlers: 4xx keep a safe message, 5xx never leak internals. */
export function registerErrorHandlers(app: FastifyInstance) {
  app.setErrorHandler((error: FastifyError, req, reply) => {
    const status = error.statusCode ?? 500;
    if (status === 429) return sendError(reply, "rate_limited", "Too many requests. Try again shortly.");
    if (status === 401) return sendError(reply, "unauthenticated", "Sign in to continue.");
    if (status === 403) return sendError(reply, "forbidden", "You do not have access to this action.");
    if (status === 404) return sendError(reply, "not_found", "Not found.");
    if (status >= 400 && status < 500) {
      // Body parse errors, oversized payloads, bad content types.
      return reply.code(status).send({ error: { code: "validation_failed", message: error.message } });
    }
    req.log.error({ err: error }, "unhandled error");
    reportError(error, { route: req.routeOptions.url ?? "unknown", method: req.method, reqId: req.id });
    return sendError(reply, "internal", "Something went wrong. Try again.");
  });

  app.setNotFoundHandler((_req, reply) => sendError(reply, "not_found", "Not found."));
}
