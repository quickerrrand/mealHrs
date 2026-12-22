import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { asVendorId, asDishId, ngn } from "@mealhrs/domain";
import { checkoutInputSchema, quoteInputSchema } from "@mealhrs/contracts";
import { getDb, ordersTable } from "../db/index";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { isCheckoutFrozen } from "../platform-state";
import { sendFailure } from "../services/errors";
import { checkout, findOrderForUser, toOrderDtos } from "../services/orders";
import { MAX_TIP_KOBO, priceQuote } from "../services/pricing";

const tipTooLarge = (tipKobo: number | undefined) => (tipKobo ?? 0) > MAX_TIP_KOBO;

export async function commerceRoutes(app: FastifyInstance) {
  // shortcut: fixture cart; the web cart is client-side and checkout reprices from the DB, so this is display-only.
  app.get("/v1/cart", async () => {
    return {
      vendorId: asVendorId("vendor-amaka"),
      orderingMode: "immediate",
      items: [
        {
          id: "cart-item-jollof",
          dishId: asDishId("dish-jollof-party"),
          offerId: "offer-dish-jollof-party",
          name: "Smoky Party Jollof Rice & Peppered Chicken",
          imageUrl: "/assets/hero-jollof.png",
          unitPrice: ngn(4200),
          quantity: 2,
          selectedOptions: [
            { name: "Protein", value: "Peppered Chicken", priceDelta: ngn(0) },
          ],
          instructions: "Pack plantain in separate container.",
        },
      ],
    };
  });

  /** Server pricing + availability (C-3). Auth optional; nothing is stored. */
  app.post("/v1/checkout/quote", async (req, reply) => {
    const input = parseOrReply(quoteInputSchema, req.body, reply);
    if (!input) return reply;
    if (tipTooLarge(input.tipKobo)) return sendError(reply, "validation_failed", "tipKobo: tip is too large.");
    return (await priceQuote(input)).quote;
  });

  /** The signed-in user's own orders only (C-2). */
  app.get("/v1/orders", { preHandler: requireUser() }, async (req) => {
    const user = req.user!;
    const rows: (typeof ordersTable.$inferSelect)[] = await getDb()
      .select()
      .from(ordersTable)
      .where(eq(ordersTable.customerId, user.id))
      .orderBy(desc(ordersTable.createdAt));
    return toOrderDtos(rows, "owner");
  });

  /** Owner, the order's kitchen, or an admin; anyone else gets 404. */
  app.get("/v1/orders/:id", { preHandler: requireUser() }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const found = await findOrderForUser(id, req.user!);
    if (!found) return sendError(reply, "not_found", "Order not found.");
    const [order] = await toOrderDtos([found.row], found.viewer);
    return order;
  });

  app.post("/v1/orders/checkout", { preHandler: requireUser("customer", "vendor", "admin") }, async (req, reply) => {
    const input = parseOrReply(checkoutInputSchema, req.body, reply);
    if (!input) return reply;
    if (tipTooLarge(input.tipKobo)) return sendError(reply, "validation_failed", "tipKobo: tip is too large.");
    const freeze = await isCheckoutFrozen();
    if (freeze.frozen) {
      return sendError(reply, "platform_frozen", freeze.reason ? `Checkout is paused: ${freeze.reason}` : "Checkout is paused.");
    }
    try {
      const result = await checkout(input, req.user!);
      return reply.code(result.status).send({ order: result.order, payment: result.payment });
    } catch (err) {
      return sendFailure(reply, err);
    }
  });
}
