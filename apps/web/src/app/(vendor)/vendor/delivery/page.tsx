import { DeliveryView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";
import { repositories } from "@/lib/repositories";

export default async function DeliveryPage() {
  const [data, areasResult] = await Promise.all([loadVendorDashboard(), repositories.delivery.getAreas()]);
  return (
    <DeliveryView
      zones={data.deliveryZones}
      pickupSettings={data.pickupSettings}
      availableAreas={areasResult.ok ? areasResult.data : []}
    />
  );
}
