import { MyWeeklyPlanRequests } from "@/features/weekly-plans/customer-weekly-plans";
import { repositories } from "@/lib/repositories";
import { requireRole } from "@/lib/session";

export default async function MyWeeklyPlansPage() {
  await requireRole("customer");
  const result = await repositories.weeklyPlans.listMine();
  if (!result.ok) throw new Error(result.error.message);
  return <MyWeeklyPlanRequests initialRequests={result.data} />;
}
