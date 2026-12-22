import { VendorDropsView } from "@/features/vendor/operations/vendor-drops-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorDropsPage() {
  const data = await loadVendorDashboard();
  return (
    <VendorDropsView
      mealDrops={data.mealDrops}
      menu={data.menu}
      deliveryZones={data.deliveryZones}
      now={new Date().toISOString()}
    />
  );
}
