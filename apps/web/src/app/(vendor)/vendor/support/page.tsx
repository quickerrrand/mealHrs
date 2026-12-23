import { VendorSupportView } from "@/features/vendor/insights/vendor-support-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorSupportPage() {
  const data = await loadVendorDashboard();
  return <VendorSupportView orders={[...data.immediateOrders, ...data.mealDropOrders]} />;
}
