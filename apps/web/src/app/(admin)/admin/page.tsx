import { AdminOverviewView } from "@/features/admin/overview/admin-overview-view";
import { loadAdminDashboard } from "@/features/admin/admin-data";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <AdminOverviewView snapshot={data} />;
}
