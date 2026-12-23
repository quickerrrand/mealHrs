import { AdminRolesView } from "@/features/admin/governance/admin-governance";
import { loadAdminDashboard } from "@/features/admin/admin-data";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <AdminRolesView roles={data.roles} />;
}
