import { refundOrderAction } from "@/features/admin/actions";
import { loadAdminDashboard } from "@/features/admin/admin-data";
import { DisputesView } from "@/features/admin/operations/admin-operations";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <DisputesView disputes={data.disputes} onRefund={refundOrderAction} />;
}
