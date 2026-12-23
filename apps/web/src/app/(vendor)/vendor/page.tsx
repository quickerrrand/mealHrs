import { updateStorefrontAction } from "@/features/vendor/catalog-actions";
import { VendorOverviewView } from "@/features/vendor/overview/overview-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";
import { usesHttpApi } from "@/lib/repositories";

export default async function VendorOverviewPage() {
  const data = await loadVendorDashboard();
  return <VendorOverviewView snapshot={data} {...(usesHttpApi ? { onSetAcceptsOrders: updateStorefrontAction } : {})} />;
}
