import { DisputeView } from "@/features/support/dispute-view";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export default async function DisputePage({ searchParams }: Readonly<{ searchParams: Promise<{ orderId?: string | string[] }> }>) {
  await requireRole("customer", "vendor", "admin");
  const [{ orderId }, ordersResult] = await Promise.all([searchParams, repositories.commerce.getOrders()]);
  if (!ordersResult.ok) throw new Error(ordersResult.error.message);
  return <DisputeView orders={ordersResult.data} initialOrderId={typeof orderId === "string" ? orderId : ""} previewMode={!usesHttpApi} />;
}
