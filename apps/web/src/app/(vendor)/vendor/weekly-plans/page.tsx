import { loadVendorCatalog } from "@/features/vendor/vendor-data";
import { VendorWeeklyPlans } from "@/features/weekly-plans/vendor-weekly-plans";
import { repositories } from "@/lib/repositories";

export default async function VendorWeeklyPlansPage() {
  const [catalog, plans, requests] = await Promise.all([loadVendorCatalog(), repositories.weeklyPlans.listVendorPlans(), repositories.weeklyPlans.listVendorRequests()]);
  if (!plans.ok) throw new Error(plans.error.message);
  if (!requests.ok) throw new Error(requests.error.message);
  return <VendorWeeklyPlans initialPlans={plans.data} initialRequests={requests.data} dishes={catalog.dishes.map(({ id, name }) => ({ id, name }))} />;
}
