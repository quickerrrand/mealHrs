import { proxyAuth } from "../_proxy";
export function GET(request: Request) { return proxyAuth(request, "me"); }
