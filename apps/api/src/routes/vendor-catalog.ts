import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  mealDropCreateInputSchema,
  mealDropPatchInputSchema,
  operatingHoursSchema,
  vendorDishInputSchema,
  vendorDishPatchSchema,
  vendorStorefrontPatchSchema,
  vendorZonesInputSchema,
} from "@mealhrs/contracts";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { sendFailure } from "../services/errors";
import {
  archiveDish,
  createDish,
  createMealDrop,
  getVendorCatalog,
  replaceZones,
  updateDish,
  updateMealDrop,
  updateStorefront,
} from "../services/catalog";
import { setHours } from "../services/hours";

const idParams = z.object({ id: z.string().trim().min(1).max(128) });
const adminQuery = z.object({ vendorId: z.string().trim().min(1).max(128).optional() });

/** A vendor acts on their own kitchen only; an admin must name one with ?vendorId=. */
function scope(req: FastifyRequest, reply: FastifyReply): string | null {
  const user = req.user!;
  if (user.role === "vendor") {
    if (user.vendorId) return user.vendorId;
    sendError(reply, "forbidden", "This account is not linked to a kitchen.");
    return null;
  }
  const query = adminQuery.safeParse(req.query ?? {});
  if (query.success && query.data.vendorId) return query.data.vendorId;
  sendError(reply, "validation_failed", "vendorId is required.");
  return null;
}

const noBody = z.unknown();

/** Parses body (and :id), resolves the kitchen, runs `work`, and maps service failures to the error contract. */
function handler<S extends z.ZodType>(
  schema: S,
  work: (vendorId: string, input: z.infer<S>, req: FastifyRequest, id: string) => Promise<unknown>,
  status = 200,
) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const vendorId = scope(req, reply);
    if (!vendorId) return reply;
    const params = idParams.safeParse(req.params ?? {});
    const input = parseOrReply(schema, req.body, reply);
    if (input === undefined) return reply;
    try {
      const body = await work(vendorId, input, req, params.success ? params.data.id : "");
      return body === undefined ? reply.code(204).send() : reply.code(status).send(body);
    } catch (err) {
      return sendFailure(reply, err);
    }
  };
}

export async function vendorCatalogRoutes(app: FastifyInstance) {
  const vendorOrAdmin = { preHandler: requireUser("vendor", "admin") };

  app.get("/v1/vendor/catalog", vendorOrAdmin, handler(noBody, (vendorId) => getVendorCatalog(vendorId)));

  app.post("/v1/vendor/dishes", vendorOrAdmin, handler(vendorDishInputSchema, (vendorId, input) => createDish(vendorId, input), 201));
  app.patch("/v1/vendor/dishes/:id", vendorOrAdmin, handler(vendorDishPatchSchema, (vendorId, input, _req, id) => updateDish(vendorId, id, input)));
  app.delete("/v1/vendor/dishes/:id", vendorOrAdmin, handler(noBody, async (vendorId, _input, _req, id) => archiveDish(vendorId, id)));

  app.post(
    "/v1/vendor/meal-drops",
    vendorOrAdmin,
    handler(mealDropCreateInputSchema, (vendorId, input) => createMealDrop(vendorId, input), 201),
  );
  app.patch(
    "/v1/vendor/meal-drops/:id",
    vendorOrAdmin,
    handler(mealDropPatchInputSchema, (vendorId, input, req, id) => updateMealDrop(vendorId, id, input, req.user!)),
  );

  app.put("/v1/vendor/zones", vendorOrAdmin, handler(vendorZonesInputSchema, async (vendorId, input) => ({ zones: await replaceZones(vendorId, input) })));
  app.patch("/v1/vendor/storefront", vendorOrAdmin, handler(vendorStorefrontPatchSchema, (vendorId, input) => updateStorefront(vendorId, input)));
  app.put("/v1/vendor/hours", vendorOrAdmin, handler(operatingHoursSchema, (vendorId, input) => setHours(vendorId, input)));
}
