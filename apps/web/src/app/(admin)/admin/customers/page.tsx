import { setUserStatusAction } from "@/features/admin/actions";
import { loadAdminDashboard } from "@/features/admin/admin-data";
import { CustomerReviewView } from "@/features/admin/operations/admin-operations";
import { usesHttpApi } from "@/lib/repositories";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <CustomerReviewView customers={data.customers} {...(usesHttpApi ? { onSetStatus: setUserStatusAction } : {})} />;
}
