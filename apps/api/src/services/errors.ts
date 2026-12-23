import type { FastifyReply } from "fastify";
import type { ApiErrorCode, Issue } from "@mealhrs/contracts";
import { sendError } from "../plugins/errors";

/** Thrown inside services (also to roll back a transaction) and turned into the contract error by the route. */
export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly issues?: Issue[],
  ) {
    super(message);
  }
}

export function sendFailure(reply: FastifyReply, err: unknown) {
  if (err instanceof ApiFailure) return sendError(reply, err.code, err.message, err.issues);
  throw err;
}

/** First row of a query that must return one (after an insert/returning or a row we just wrote). */
export function one<T>(rows: readonly T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error("Expected a row");
  return row;
}
