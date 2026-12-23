import type { FastifyInstance } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { moderationReasonInputSchema, reviewInputSchema } from "@mealhrs/contracts";
import { getDb, vendorsTable } from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { sendFailure } from "../services/errors";
import { createReview, hideReview, listVendorReviews } from "../services/reviews";

const idParams = z.object({ id: z.string().trim().min(1).max(128) });
const vendorParams = z.object({ vendorId: z.string().trim().min(1).max(128) });

export async function reviewRoutes(app: FastifyInstance) {
  app.post("/v1/orders/:id/review", { preHandler: requireUser() }, async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    const input = params && parseOrReply(reviewInputSchema, req.body, reply);
    if (!params || !input) return reply;
    try {
      return reply.code(201).send({ review: await createReview(req.user!, params.id, input) });
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.get("/v1/catalog/vendors/:vendorId/reviews", async (req, reply) => {
    const params = parseOrReply(vendorParams, req.params, reply);
    if (!params) return reply;
    const [vendor]: { id: string }[] = await getDb()
      .select({ id: vendorsTable.id })
      .from(vendorsTable)
      .where(and(eq(vendorsTable.id, params.vendorId), eq(vendorsTable.status, "approved")))
      .limit(1);
    if (!vendor) return sendError(reply, "not_found", "Vendor not found");
    return listVendorReviews(vendor.id);
  });

  app.post("/v1/admin/reviews/:id/hide", { preHandler: requireUser("admin") }, async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    const input = params && parseOrReply(moderationReasonInputSchema, req.body, reply);
    if (!params || !input) return reply;
    try {
      await hideReview(params.id, input.reason, req.user!);
      return reply.code(204).send();
    } catch (err) {
      return sendFailure(reply, err);
    }
  });
}
