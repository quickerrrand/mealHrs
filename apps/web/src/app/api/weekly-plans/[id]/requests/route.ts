import { proxyWeeklyPlan } from "../../../_weekly-plan-proxy";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) { const { id } = await params; if (!/^[\w-]{1,128}$/.test(id)) return Response.json({ error: "Invalid plan" }, { status: 400 }); return proxyWeeklyPlan(request, `/v1/weekly-plans/${id}/requests`, "POST"); }
