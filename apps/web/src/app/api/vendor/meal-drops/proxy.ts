import { NextResponse } from "next/server";

export async function proxyVendorMealDrops(request: Request, method: "GET" | "POST" | "PATCH", id?: string) {
  if (method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    if (!request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "JSON request required" }, { status: 415 });
  }
  const session = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("mealhrs_session="));
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  try {
    const body = method === "GET" ? undefined : await request.text();
    if (body && body.length > 65_536) return NextResponse.json({ error: "Meal Drop request is too large" }, { status: 413 });
    const baseUrl = (process.env.API_URL || "http://127.0.0.1:4000").replace(/\/+$/, "");
    const upstream = await fetch(`${baseUrl}/v1/vendor/meal-drops${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), Cookie: session },
      ...(body !== undefined ? { body } : {}),
      cache: "no-store",
    });
    return new NextResponse(await upstream.text(), { status: upstream.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Meal Drop service is temporarily unavailable" }, { status: 503 });
  }
}
