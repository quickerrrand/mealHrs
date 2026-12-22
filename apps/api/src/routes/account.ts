import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import {
  getDb,
  usersTable,
} from "../db/index";

export async function accountRoutes(app: FastifyInstance) {

  /* -------------------------------------------------------------------------- */
  /* ACCOUNT & PROFILES                                                         */
  /* -------------------------------------------------------------------------- */

  app.get("/v1/account/profile", async () => {
    const db = getDb();
    const users = await db.select().from(usersTable).where(eq(usersTable.id, "customer-teni"));
    const user = users[0];

    return {
      id: user?.id ?? "customer-teni",
      name: user?.name ?? "Teni Adebayo",
      email: user?.email ?? "teni@example.com",
      phone: user?.phone ?? "+234 803 123 4567",
      status: user?.status ?? "active",
      role: "customer",
    };
  });

  app.get("/v1/account/addresses", async () => {
    return [
      {
        id: "addr-1",
        label: "Home",
        line1: "12 Community Road",
        area: "Ikotun",
        state: "Lagos",
        isDefault: true,
      },
      {
        id: "addr-2",
        label: "Office",
        line1: "Plot 4, Admiralty Way",
        area: "Lekki Phase 1",
        state: "Lagos",
        isDefault: false,
      },
    ];
  });
}
