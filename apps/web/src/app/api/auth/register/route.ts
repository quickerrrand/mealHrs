import { proxyAuth } from "../_proxy";
export function POST(request: Request) { return proxyAuth(request, "register"); }
