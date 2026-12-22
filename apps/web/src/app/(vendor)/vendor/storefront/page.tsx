import { StorefrontView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function StorefrontPage() {
  const data = await loadVendorDashboard();
  return <StorefrontView storefront={data.storefront} />;
}
