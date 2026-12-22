import { reviewVendorApplicationAction } from "@/features/admin/actions";
import { VendorApplicationsView } from "@/features/admin/operator/vendor-applications-view";
import { repositories } from "@/lib/repositories";

export default async function Page() {
  const result = await repositories.admin.listVendorApplications();
  if (!result.ok) throw new Error(result.error.message);
  return <VendorApplicationsView applications={result.data} onReview={reviewVendorApplicationAction} />;
}
