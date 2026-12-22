import { VendorOverviewView } from "@/features/vendor/overview/overview-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorOverviewPage() {
  const data = await loadVendorDashboard();
  return <VendorOverviewView snapshot={data}/>;
}
