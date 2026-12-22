import type { Metadata } from "next";
import { OrdersView } from "@/features/orders/orders-view";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Orders" };

export default async function OrdersPage() {
  await requireRole("customer", "vendor", "admin");
  const result = await repositories.commerce.getOrders();
  // An outage must not look like "no orders" (M-10): let the error boundary offer a retry.
  if (!result.ok) throw new Error(result.error.message);
  return <OrdersView orders={result.data} />;
}
