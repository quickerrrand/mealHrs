import { CustomerReviewView } from "@/features/admin/operations/admin-operations";
import { loadAdminDashboard } from "@/features/admin/admin-data";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <CustomerReviewView customers={data.customers} />;
}
