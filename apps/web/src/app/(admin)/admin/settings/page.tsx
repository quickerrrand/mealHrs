import { setCheckoutFreezeAction } from "@/features/admin/actions";
import { loadAdminDashboard } from "@/features/admin/admin-data";
import { AdminSettingsView } from "@/features/admin/governance/admin-governance";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <AdminSettingsView settings={data.settings} onSetFreeze={setCheckoutFreezeAction} />;
}
