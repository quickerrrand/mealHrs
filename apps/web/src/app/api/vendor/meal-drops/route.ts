import { proxyVendorMealDrops } from "./proxy";

export function GET(request: Request) { return proxyVendorMealDrops(request, "GET"); }
export function POST(request: Request) { return proxyVendorMealDrops(request, "POST"); }
