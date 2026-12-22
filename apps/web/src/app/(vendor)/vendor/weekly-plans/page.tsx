import { repositories } from "@/lib/repositories";
import { VendorWeeklyPlans } from "@/features/weekly-plans/vendor-weekly-plans";
import { notFound } from "next/navigation";
export default async function WeeklyPlansPage() {
  const result = await repositories.vendor.getDashboard();
  if (!result.ok) notFound();
  const preview = await repositories.weeklyPlans.listByVendor(result.data.vendor.id);
  return <VendorWeeklyPlans initialPlans={preview.ok ? preview.data : []} menu={result.data.menu} liveApi={process.env.NEXT_PUBLIC_USE_HTTP_API === "true" || process.env.USE_HTTP_API === "true"}/>;
}
