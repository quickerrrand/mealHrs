import type { FastifyInstance } from "fastify";
import { eq, desc } from "drizzle-orm";
import {
  getDb,
  ordersTable,
} from "../db/index";
import {
  asVendorId,
  asDishId,
  asOrderId,
  ngn,
} from "@mealhrs/domain";
import { platformKillswitch } from "../platform-state";

export async function commerceRoutes(app: FastifyInstance) {

  /* -------------------------------------------------------------------------- */
  /* COMMERCE & CART                                                            */
  /* -------------------------------------------------------------------------- */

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

  app.get("/v1/orders", async () => {
    const db = getDb();
    const orders = await db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt));
    return orders.map((o: typeof ordersTable.$inferSelect) => ({
      id: asOrderId(o.id),
      reference: o.reference,
      vendorId: asVendorId(o.vendorId),
      vendorName: o.vendorName,
      total: ngn(o.totalNgn),
      subtotal: ngn(o.subtotalNgn),
      deliveryFee: ngn(o.deliveryFeeNgn),
      serviceFee: ngn(o.packagingFeeNgn),
      fulfillmentMode: o.fulfillmentMode as "delivery" | "pickup",
      orderingMode: "immediate" as const,
      fulfillmentStatus: o.fulfillmentStatus as any,
      orderStatus: "confirmed" as const,
      paymentStatus: o.paymentStatus as any,
      fulfillmentWindow: "35–50 min",
      deliveryAddress: o.deliveryAddress,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      items: JSON.parse(o.items),
      createdAt: o.createdAt.toISOString(),
      events: [
        { label: "Order received", occurredAt: "10:15 AM", detail: "Kitchen confirmed ticket." },
      ],
    }));
  });

  app.get("/v1/orders/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const matches = await db.select().from(ordersTable).where(eq(ordersTable.id, id));
    const order = matches[0] ?? (await db.select().from(ordersTable).where(eq(ordersTable.reference, id)))[0];

    if (!order) {
      return reply.code(404).send({ error: "Order not found" });
    }

    return {
      id: asOrderId(order.id),
      reference: order.reference,
      vendorId: asVendorId(order.vendorId),
      vendorName: order.vendorName,
      total: ngn(order.totalNgn),
      subtotal: ngn(order.subtotalNgn),
      deliveryFee: ngn(order.deliveryFeeNgn),
      serviceFee: ngn(order.packagingFeeNgn),
      fulfillmentMode: order.fulfillmentMode as "delivery" | "pickup",
      orderingMode: "immediate" as const,
      fulfillmentStatus: order.fulfillmentStatus as any,
      orderStatus: "confirmed" as const,
      paymentStatus: order.paymentStatus as any,
      fulfillmentWindow: "35–50 min",
      deliveryAddress: order.deliveryAddress,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      items: JSON.parse(order.items),
      createdAt: order.createdAt.toISOString(),
      events: [
        { label: "Order confirmed", occurredAt: "10:15 AM", detail: "Kitchen confirmed ticket." },
      ],
    };
  });

  app.post("/v1/orders/checkout", async (req, reply) => {
    const body = req.body as any;
    const db = getDb();

    if (platformKillswitch.killswitchActive) {
      return reply.code(503).send({
        error: "Emergency platform freeze active",
        reason: platformKillswitch.reason,
      });
    }

    const orderId = `order-mh-${Math.floor(10000 + Math.random() * 90000)}`;
    const reference = `MH-${Math.floor(20000 + Math.random() * 80000)}`;
    const paystackRef = `pstk_${Math.random().toString(36).substring(2, 12)}`;
    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    const hasLivePaystackKey = Boolean(
      paystackSecret &&
      (paystackSecret.startsWith("sk_test_") || paystackSecret.startsWith("sk_live_")) &&
      !paystackSecret.includes("placeholder")
    );

    const initialPaymentStatus = body.paymentStatus ?? (hasLivePaystackKey ? "pending" : "paid");

    const newOrder = {
      id: orderId,
      reference,
      customerId: body.customerId ?? "customer-teni",
      vendorId: body.vendorId,
      vendorName: body.vendorName ?? "Independent Kitchen",
      totalNgn: Number(body.totalNgn ?? 9500),
      subtotalNgn: Number(body.subtotalNgn ?? 8400),
      deliveryFeeNgn: Number(body.deliveryFeeNgn ?? 800),
      packagingFeeNgn: Number(body.packagingFeeNgn ?? 300),
      fulfillmentMode: body.fulfillmentMode ?? "delivery",
      fulfillmentStatus: "received",
      paymentStatus: initialPaymentStatus,
      deliveryAddress: body.deliveryAddress ?? "12 Community Road, Ikotun, Lagos",
      customerName: body.customerName ?? "Teni Adebayo",
      customerPhone: body.customerPhone ?? "+234 803 123 4567",
      paystackReference: paystackRef,
      items: JSON.stringify(body.items ?? []),
    };

    await db.insert(ordersTable).values(newOrder);

    let authorizationUrl = `https://checkout.paystack.com/${paystackRef}`;
    const callbackUrl = body.callbackUrl || `http://localhost:3000/checkout/payment-result?orderId=${orderId}&reference=${paystackRef}`;

    // If a live/test Paystack secret key is provided, initialize a real Paystack transaction
    if (hasLivePaystackKey && paystackSecret) {
      try {
        const paystackRes = await fetch("https://api.paystack.co/transaction/initialize", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${paystackSecret}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: body.customerEmail || "customer@mealhrs.com",
            amount: Math.round(Number(newOrder.totalNgn) * 100), // in kobo
            reference: paystackRef,
            callback_url: callbackUrl,
            metadata: {
              orderId,
              orderReference: reference,
              vendorId: newOrder.vendorId,
              vendorName: newOrder.vendorName,
              customerName: newOrder.customerName,
            },
          }),
        });

        const paystackJson = (await paystackRes.json()) as any;
        if (paystackJson.status && paystackJson.data?.authorization_url) {
          authorizationUrl = paystackJson.data.authorization_url;
        }
      } catch (err) {
        // Fall back gracefully if Paystack network is unreachable
      }
    } else if (!hasLivePaystackKey && body.callbackUrl) {
      const sep = body.callbackUrl.includes("?") ? "&" : "?";
      authorizationUrl = `${body.callbackUrl}${sep}orderId=${orderId}&reference=${paystackRef}`;
    }

    return reply.code(201).send({
      success: true,
      order: {
        id: asOrderId(newOrder.id),
        reference: newOrder.reference,
        vendorId: asVendorId(newOrder.vendorId),
        vendorName: newOrder.vendorName,
        orderingMode: "immediate",
        fulfillmentMode: newOrder.fulfillmentMode,
        fulfillmentStatus: "scheduled",
        orderStatus: "confirmed",
        paymentStatus: newOrder.paymentStatus,
        fulfillmentWindow: "35–50 min",
        subtotal: ngn(newOrder.subtotalNgn),
        deliveryFee: ngn(newOrder.deliveryFeeNgn),
        serviceFee: ngn(newOrder.packagingFeeNgn),
        total: ngn(newOrder.totalNgn),
        createdAt: new Date().toISOString(),
        items: body.items ?? [],
        events: [{ label: "Order placed", occurredAt: "Just now", detail: "Payment received." }],
      },
      paystackAuthorizationUrl: authorizationUrl,
      paystackReference: paystackRef,
    });
  });
}
