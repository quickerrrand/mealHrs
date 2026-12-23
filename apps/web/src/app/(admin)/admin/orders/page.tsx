import { refundOrderAction } from "@/features/admin/actions";
import { loadAdminDashboard } from "@/features/admin/admin-data";
import { OrderReviewView } from "@/features/admin/operations/admin-operations";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <OrderReviewView orders={data.orders} onRefund={refundOrderAction} />;
}
