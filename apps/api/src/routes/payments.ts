import type { FastifyInstance, FastifyReply } from "fastify";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { simulatorCompleteInputSchema, type AuthUser, type PaymentStatusResponse } from "@mealhrs/contracts";
import { asOrderId } from "@mealhrs/domain";
import { getDb, ordersTable } from "../db/index";
import { env } from "../env";
import { requireUser } from "../plugins/auth";
import { parseOrReply, sendError } from "../plugins/errors";
import { markPaid, markPaymentFailed, verifyWithPaystack } from "../services/payments";
import { applyRefundOutcome } from "../services/refunds";

type OrderRow = typeof ordersTable.$inferSelect;

/** Order behind a payment reference, if the user is its owner, its kitchen or an admin. */
async function orderForPayment(reference: string, user: AuthUser): Promise<{ order: OrderRow; owner: boolean } | null> {
  const [order]: OrderRow[] = await getDb().select().from(ordersTable).where(eq(ordersTable.paymentReference, reference)).limit(1);
  if (!order) return null;
  const owner = order.customerId === user.id;
  const allowed = owner || user.role === "admin" || (user.role === "vendor" && user.vendorId === order.vendorId);
  return allowed ? { order, owner } : null;
}

async function statusResponse(reference: string, reply: FastifyReply) {
  const [order]: OrderRow[] = await getDb().select().from(ordersTable).where(eq(ordersTable.paymentReference, reference)).limit(1);
  if (!order) return sendError(reply, "not_found", "Payment not found.");
  const body: PaymentStatusResponse = {
    reference,
    orderId: asOrderId(order.id),
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
  };
  return body;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
/** Untrusted webhook ids: strings and numbers only, so distinct events never share "[object Object]". */
const scalar = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

export async function paymentsRoutes(app: FastifyInstance) {
  /**
   * Read-only status for the payment-result page (C-4). In paystack mode a pending payment is verified
   * server-side and applied through the same idempotent markPaid as the webhook.
   */
  app.get("/v1/payments/:reference/status", { preHandler: requireUser() }, async (req, reply) => {
    const { reference } = req.params as { reference: string };
    const found = await orderForPayment(reference, req.user!);
    if (!found) return sendError(reply, "not_found", "Payment not found.");
    if (env.PAYMENTS_MODE === "paystack" && found.order.paymentProvider === "paystack" && found.order.paymentStatus === "pending") {
      try {
        await verifyWithPaystack(reference);
      } catch (err) {
        req.log.warn({ err }, "paystack verify failed; returning stored status");
      }
    }
    return statusResponse(reference, reply);
  });

  /** Simulator checkout completion: owner only, never in production; same transitions as the webhook. */
  app.post("/v1/payments/simulator/:reference/complete", { preHandler: requireUser() }, async (req, reply) => {
    if (env.PAYMENTS_MODE !== "simulator" || env.NODE_ENV === "production") {
      return sendError(reply, "not_found", "Not found.");
    }
    const input = parseOrReply(simulatorCompleteInputSchema, req.body, reply);
    if (!input) return reply;
    const { reference } = req.params as { reference: string };
    const found = await orderForPayment(reference, req.user!);
    if (!found?.owner || found.order.paymentProvider !== "simulator") return sendError(reply, "not_found", "Payment not found.");

    const event = { provider: "simulator" as const, providerEventId: `sim:${reference}` };
    if (input.outcome === "success") {
      await markPaid(reference, {
        ...event,
        eventType: "charge.success",
        amountKobo: found.order.totalKobo,
        currency: found.order.currency,
      });
    } else {
      await markPaymentFailed(reference, { ...event, eventType: "charge.failed" }, "Payment was declined.");
    }
    return statusResponse(reference, reply);
  });

  /**
   * Paystack webhook (C-5): HMAC-SHA512 of the raw body with PAYSTACK_SECRET_KEY, no fallback secret.
   * Valid events always get 200 so Paystack stops retrying; duplicates and mismatches are recorded no-ops.
   */
  app.post("/v1/payments/paystack/webhook", async (req, reply) => {
    const secret = env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      req.log.error("PAYSTACK_SECRET_KEY is not set; rejecting webhook");
      return sendError(reply, "internal", "Something went wrong. Try again.");
    }
    const signature = req.headers["x-paystack-signature"];
    if (typeof signature !== "string" || !req.rawBody) return sendError(reply, "unauthenticated", "Invalid signature.");

    const expected = crypto.createHmac("sha512", secret).update(req.rawBody).digest();
    const given = Buffer.from(signature, "hex");
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return sendError(reply, "unauthenticated", "Invalid signature.");
    }

    const payload: unknown = req.body;
    const event = isRecord(payload) && typeof payload.event === "string" ? payload.event : "";
    const data = isRecord(payload) && isRecord(payload.data) ? payload.data : {};
    const eventId = `${event}:${scalar(data.id) || scalar(data.reference)}`;

    if (event === "charge.success" && typeof data.reference === "string" && data.status === "success") {
      const result = await markPaid(data.reference, {
        provider: "paystack",
        providerEventId: eventId,
        eventType: event,
        amountKobo: Number.isSafeInteger(data.amount) ? Number(data.amount) : -1, // -1 never matches a total
        currency: typeof data.currency === "string" ? data.currency : "",
      });
      return { received: true, result };
    }
    if ((event === "refund.processed" || event === "refund.failed") && scalar(data.id)) {
      const applied = await applyRefundOutcome(
        { providerRefundId: scalar(data.id) },
        event === "refund.processed" ? "processed" : "failed",
        { provider: "paystack", providerEventId: eventId, eventType: event },
      );
      return { received: true, applied };
    }
    return { received: true };
  });
}
