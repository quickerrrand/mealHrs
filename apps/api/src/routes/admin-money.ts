import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { adminRefundInputSchema, type RefundResponse } from "@mealhrs/contracts";
import { getDb, refundsTable } from "../db/index";
import { env } from "../env";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { one, sendFailure } from "../services/errors";
import { processOutbox, requestRefund } from "../services/refunds";
import { reconcile } from "../services/reconcile";

const admin = { preHandler: requireUser("admin") };

export async function adminMoneyRoutes(app: FastifyInstance) {
  /** Refund (full when amountKobo is omitted). Idempotent on idempotencyKey; executed by the outbox worker. */
  app.post("/v1/admin/orders/:id/refund", admin, async (req, reply) => {
    const input = parseOrReply(adminRefundInputSchema, req.body, reply);
    if (!input) return reply;
    const { id } = req.params as { id: string };
    let refundId: string;
    try {
      refundId = (await requestRefund(id, { ...input, actorId: req.user!.id })).id;
    } catch (err) {
      return sendFailure(reply, err);
    }
    // shortcut: kicks the outbox inline because no worker process exists yet; retries need a scheduled processOutbox().
    await processOutbox().catch((err: unknown) => req.log.error({ err }, "outbox run failed"));
    const refund: typeof refundsTable.$inferSelect = one(await getDb().select().from(refundsTable).where(eq(refundsTable.id, refundId)).limit(1));
    const body: RefundResponse = { refund: { id: refund.id, status: refund.status, amountKobo: refund.amountKobo } };
    return reply.code(202).send(body);
  });

  /** Paid orders vs Paystack for a date range (H-4). ?from=&to= ISO dates; defaults to the last 24 hours. */
  app.get("/v1/admin/reconciliation", admin, async (req, reply) => {
    const { from, to } = req.query as { from?: string; to?: string };
    const range = { from: from ? new Date(from) : new Date(Date.now() - 24 * 60 * 60 * 1000), to: to ? new Date(to) : new Date() };
    if (Number.isNaN(range.from.getTime()) || Number.isNaN(range.to.getTime()) || range.from >= range.to) {
      return sendError(reply, "validation_failed", "from and to must be ISO dates with from before to.");
    }
    try {
      return await reconcile(range);
    } catch (err) {
      req.log.error({ err }, "reconciliation failed");
      return sendError(reply, "payments_unavailable", "Could not reach the payment provider.");
    }
  });

  /** Settlements are legal-gated: 403 feature_disabled until FEATURE_PAYOUTS=true, and not built beyond that. */
  app.get("/v1/admin/settlements", admin, async (_req, reply) => {
    if (!env.FEATURE_PAYOUTS) return sendError(reply, "feature_disabled", "Payouts are not available yet.");
    return { settlements: [] };
  });
}
