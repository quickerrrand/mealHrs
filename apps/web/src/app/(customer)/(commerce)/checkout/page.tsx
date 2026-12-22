import type { Metadata } from "next";
import { CheckoutView } from "@/features/checkout/checkout-view";
import { getActiveAreaId } from "@/lib/active-area";
import { repositories, usesHttpApi } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Checkout" };

export default async function CheckoutPage() {
  await requireRole("customer", "vendor", "admin");
  const [addressesResult, areasResult, mealsResult, statusResult, activeAreaId] = await Promise.all([
    repositories.account.getAddresses(),
    repositories.delivery.getAreas(),
    repositories.catalog.listMeals(),
    repositories.commerce.getPlatformStatus(),
    getActiveAreaId(),
  ]);
  // Outages show the error boundary with a retry instead of a misleading 404 (M-10).
  if (!areasResult.ok) throw new Error(areasResult.error.message);
  if (!mealsResult.ok) throw new Error(mealsResult.error.message);
  if (!statusResult.ok) throw new Error(statusResult.error.message);
  const vendors = [...new Map(mealsResult.data.map((entry) => [entry.vendor.id, entry.vendor])).values()];
  const checkoutPause = statusResult.data.checkoutFrozen ? (statusResult.data.reason ?? "") : null;
  return (
    <CheckoutView
      activeAreaId={activeAreaId}
      addresses={addressesResult.ok ? addressesResult.data : []}
      areas={areasResult.data}
      checkoutPause={checkoutPause}
      previewMode={!usesHttpApi}
      vendors={vendors}
    />
  );
}
