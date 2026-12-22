import type { Metadata } from "next";
import { ProfileScreen } from "@/features/account/profile-screen";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireRole("customer", "vendor", "admin");
  const ordersResult = await repositories.commerce.getOrders();
  if (!ordersResult.ok) throw new Error(ordersResult.error.message);
  const activeOrder = ordersResult.data.find((order) => order.fulfillmentStatus !== "delivered" && order.orderStatus !== "cancelled" && order.paymentStatus !== "failed") ?? null;
  return <ProfileScreen user={user} activeOrder={activeOrder} previewMode={!usesHttpApi} />;
}
