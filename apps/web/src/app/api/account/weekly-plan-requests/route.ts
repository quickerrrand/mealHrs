import { proxyWeeklyPlan } from "../../_weekly-plan-proxy";
export function GET(request: Request) { return proxyWeeklyPlan(request, "/v1/account/weekly-plan-requests", "GET"); }
