import { VendorReviewView } from "@/features/admin/operations/admin-operations";
import { loadAdminDashboard } from "@/features/admin/admin-data";

export default async function Page() {
  const data = await loadAdminDashboard();
  return <VendorReviewView vendors={data.vendors} />;
}
