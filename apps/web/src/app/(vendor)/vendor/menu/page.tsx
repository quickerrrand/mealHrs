import { VendorMenuView } from "@/features/vendor/operations/vendor-menu-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorMenuPage() {
  const data = await loadVendorDashboard();
  return <VendorMenuView menu={data.menu} operatingSchedule={data.operatingSchedule} />;
}
