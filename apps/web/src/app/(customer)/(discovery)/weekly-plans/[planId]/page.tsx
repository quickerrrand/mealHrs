import { notFound } from "next/navigation";
import { WeeklyPlanDetail } from "@/features/weekly-plans/customer-weekly-plans";
import { repositories } from "@/lib/repositories";
import { getSessionUser } from "@/lib/session";

export default async function WeeklyPlanPage({ params }: Readonly<{ params: Promise<{ planId: string }> }>) {
  const { planId } = await params;
  const [result, user] = await Promise.all([repositories.weeklyPlans.get(planId), getSessionUser()]);
  if (!result.ok) {
    if (result.error.code === "not_found") notFound();
    throw new Error(result.error.message);
  }
  const dishIds = [...new Set(result.data.days.flatMap((day) => day.items.map((item) => item.dishId)))];
  const dishes = await Promise.all(dishIds.map((dishId) => repositories.catalog.getDish(dishId)));
  const names = Object.fromEntries(dishIds.map((dishId, index) => {
    const dish = dishes[index];
    return [dishId, dish?.ok ? dish.data.dish.name : "Meal"];
  }));
  const viewer = !user ? "signed_out" : user.role === "customer" ? "customer" : "other";
  return <WeeklyPlanDetail plan={result.data} dishes={names} viewer={viewer} />;
}
