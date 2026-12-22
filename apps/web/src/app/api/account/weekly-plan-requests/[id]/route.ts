import { proxyWeeklyPlan } from "../../../_weekly-plan-proxy";
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) { const { id } = await params; if (!/^[\w-]{1,128}$/.test(id)) return Response.json({ error: "Invalid request" }, { status: 400 }); return proxyWeeklyPlan(request, `/v1/account/weekly-plan-requests/${id}`, "DELETE"); }
