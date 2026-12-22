import { ModerationView } from "@/features/admin/operations/admin-operations";
import { loadAdminDashboard } from "@/features/admin/admin-data";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <ModerationView items={data.moderation} />;
}
