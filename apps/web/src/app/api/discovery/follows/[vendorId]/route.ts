import { NextResponse } from "next/server";

async function mutate(request: Request, context: { params: Promise<{ vendorId: string }> }, method: "PUT" | "DELETE") {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const session = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("mealhrs_session="));
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const { vendorId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(vendorId)) return NextResponse.json({ error: "Invalid kitchen" }, { status: 400 });
  try {
    const base = (process.env.API_URL || "http://127.0.0.1:4000").replace(/\/+$/, "");
    const response = await fetch(`${base}/v1/discovery/followed-vendors/${vendorId}`, { method, headers: { Cookie: session }, cache: "no-store" });
    return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Following is temporarily unavailable" }, { status: 503 });
  }
}

export function PUT(request: Request, context: { params: Promise<{ vendorId: string }> }) { return mutate(request, context, "PUT"); }
export function DELETE(request: Request, context: { params: Promise<{ vendorId: string }> }) { return mutate(request, context, "DELETE"); }
