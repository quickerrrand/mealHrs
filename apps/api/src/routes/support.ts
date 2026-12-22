import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { supportCaseInputSchema, supportResolveInputSchema } from "@mealhrs/contracts";
import { requireUser } from "../plugins/auth";
import { parseOrReply } from "../plugins/errors";
import { sendFailure } from "../services/errors";
import { createCase, listAllCases, listMyCases, resolveCase } from "../services/support";

const idParams = z.object({ id: z.string().trim().min(1).max(128) });

export async function supportRoutes(app: FastifyInstance) {
  const signedIn = { preHandler: requireUser() };
  const adminOnly = { preHandler: requireUser("admin") };

  app.post("/v1/support/cases", signedIn, async (req, reply) => {
    const input = parseOrReply(supportCaseInputSchema, req.body, reply);
    if (!input) return reply;
    try {
      return reply.code(201).send({ case: await createCase(req.user!.id, input) });
    } catch (err) {
      return sendFailure(reply, err);
    }
  });

  app.get("/v1/support/cases", signedIn, async (req) => ({ items: await listMyCases(req.user!.id) }));

  app.get("/v1/admin/support/cases", adminOnly, async () => ({ items: await listAllCases() }));

  app.post("/v1/admin/support/cases/:id/resolve", adminOnly, async (req, reply) => {
    const params = parseOrReply(idParams, req.params, reply);
    const input = params && parseOrReply(supportResolveInputSchema, req.body, reply);
    if (!params || !input) return reply;
    try {
      return { case: await resolveCase(params.id, input, req.user!) };
    } catch (err) {
      return sendFailure(reply, err);
    }
  });
}
