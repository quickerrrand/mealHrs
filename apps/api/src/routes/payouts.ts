import type { FastifyInstance, FastifyReply } from "fastify";
import { createPayoutBatchInputSchema, type PayoutBatchesResponse, type PayoutBatchResponse, type PayoutLinesResponse } from "@mealhrs/contracts";
import { env } from "../env";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { createDraftBatch, listPayoutBatches, vendorBalance, vendorPayoutLines } from "../services/payouts";
import { vendorScope } from "./vendor";

const vendorOrAdmin = { preHandler: requireUser("vendor", "admin") };
const admin = { preHandler: requireUser("admin") };

/** Legal-gated (C-9): 403 feature_disabled until FEATURE_PAYOUTS=true. Returns true when the request was refused. */
function payoutsOff(reply: FastifyReply): boolean {
  if (env.FEATURE_PAYOUTS) return false;
  sendError(reply, "feature_disabled", "Payouts are not available yet.");
  return true;
}

/** EG-8: balances and draft payout batches. Nothing here moves money. */
export async function payoutsRoutes(app: FastifyInstance) {
  app.get("/v1/vendor/balance", vendorOrAdmin, async (req, reply) => {
    if (payoutsOff(reply)) return reply;
    const vendorId = vendorScope(req, reply);
    if (!vendorId) return reply;
    return vendorBalance(vendorId);
  });

  app.get("/v1/vendor/payouts", vendorOrAdmin, async (req, reply) => {
    if (payoutsOff(reply)) return reply;
    const vendorId = vendorScope(req, reply);
    if (!vendorId) return reply;
    const body: PayoutLinesResponse = { items: await vendorPayoutLines(vendorId) };
    return body;
  });

  app.post("/v1/admin/payout-batches", admin, async (req, reply) => {
    if (payoutsOff(reply)) return reply;
    const input = parseOrReply(createPayoutBatchInputSchema, req.body, reply);
    if (!input) return reply;
    const { batch, created } = await createDraftBatch(input.idempotencyKey, req.user!.id);
    const body: PayoutBatchResponse = { batch };
    return reply.code(created ? 201 : 200).send(body);
  });

  app.get("/v1/admin/payout-batches", admin, async (_req, reply) => {
    if (payoutsOff(reply)) return reply;
    const body: PayoutBatchesResponse = { items: await listPayoutBatches() };
    return body;
  });

  /** OD-1: no transfers until the settlement model is approved, whatever the flag says. */
  app.post("/v1/admin/payout-batches/:id/execute", admin, async (_req, reply) =>
    sendError(reply, "feature_disabled", "Payout execution is not available until the settlement model is approved"),
  );
}
