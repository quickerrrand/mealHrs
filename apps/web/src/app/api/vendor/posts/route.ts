import { proxyVendorPosts } from "./proxy";

export function GET(request: Request) { return proxyVendorPosts(request, "GET"); }
export function POST(request: Request) { return proxyVendorPosts(request, "POST"); }
