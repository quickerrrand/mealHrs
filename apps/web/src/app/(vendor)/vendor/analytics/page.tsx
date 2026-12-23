import { AnalyticsView } from "@/features/vendor/insights/vendor-insights";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function AnalyticsPage() {
  const data = await loadVendorDashboard();
  return <AnalyticsView analytics={data.analytics} />;
}
