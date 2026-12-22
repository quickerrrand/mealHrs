import { proxyVendorDishes } from "./proxy";

export function GET(request: Request) { return proxyVendorDishes(request, "GET"); }
export function POST(request: Request) { return proxyVendorDishes(request, "POST"); }
