import { notFound } from "next/navigation";
import { repositories } from "@/lib/repositories";
import { WeeklyPlanDetail } from "@/features/weekly-plans/customer-weekly-plans";
export default async function WeeklyPlanPage({ params }: Readonly<{ params: Promise<{ planId: string }> }>) {
  const { planId } = await params;
  const result = await repositories.weeklyPlans.get(planId);
  if (!result.ok) notFound();
  const dishes = await Promise.all(result.data.days.flatMap((day) => day.items).map((item) => repositories.catalog.getDish(item.dishId)));
  const names: Record<string, string> = {};
  result.data.days.flatMap((day) => day.items).forEach((item, index) => { names[item.dishId] = dishes[index]?.ok ? dishes[index].data.dish.name : "Meal"; });
  return <WeeklyPlanDetail plan={result.data} dishes={names} liveApi={process.env.NEXT_PUBLIC_USE_HTTP_API === "true" || process.env.USE_HTTP_API === "true"}/>;
}
