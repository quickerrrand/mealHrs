import { AdminDeliveryView } from "@/features/admin/governance/admin-governance";
import { loadAdminDashboard } from "@/features/admin/admin-data";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <AdminDeliveryView zones={data.deliveryZones} />;
}
