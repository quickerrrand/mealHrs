import { VendorNotificationsView } from "@/features/vendor/insights/vendor-notifications-view";
import { loadVendorDashboard } from "@/features/vendor/vendor-data";

export default async function VendorNotificationsPage() {
  const data = await loadVendorDashboard();
  return <VendorNotificationsView initialNotifications={data.notifications} />;
}
