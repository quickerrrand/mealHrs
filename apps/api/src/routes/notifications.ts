import type { FastifyInstance } from "fastify";
import type { NotificationsResponse } from "@mealhrs/contracts";
import { requireUser } from "../plugins/auth";
import { sendError } from "../plugins/errors";
import { listNotifications, markNotificationRead } from "../services/notifications";

/** EG-16 in-app notifications for any signed-in user (customers, kitchens, admins). */
export async function notificationsRoutes(app: FastifyInstance) {
  app.get("/v1/notifications", { preHandler: requireUser() }, async (req) => {
    const rows = await listNotifications(req.user!.id);
    const body: NotificationsResponse = {
      items: rows.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        orderId: n.orderId,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
    };
    return body;
  });

  app.post("/v1/notifications/:id/read", { preHandler: requireUser() }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(await markNotificationRead(id, req.user!.id))) return sendError(reply, "not_found", "Notification not found.");
    return reply.code(204).send();
  });
}
