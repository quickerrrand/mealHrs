import { VendorCustomersView } from "@/features/vendor/insights/vendor-customers-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorCustomersPage() {
  const data = await loadVendorDashboard();
  return <VendorCustomersView customers={data.customers} />;
}
