import { repositories } from "@/lib/repositories";
import { MyWeeklyPlanRequests } from "@/features/weekly-plans/customer-weekly-plans";
import { redirect } from "next/navigation";
export default async function MyWeeklyPlansPage() {
  const result = await repositories.weeklyPlans.listMine();
  if (!result.ok && result.error.code === "unauthorized") redirect("/auth");
  if (!result.ok) throw new Error(result.error.message);
  return <MyWeeklyPlanRequests initialRequests={result.data} liveApi={process.env.NEXT_PUBLIC_USE_HTTP_API === "true" || process.env.USE_HTTP_API === "true"}/>;
}
