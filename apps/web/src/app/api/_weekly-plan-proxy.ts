import { NextResponse } from "next/server";

export async function proxyWeeklyPlan(request: Request, path: string, method: "GET" | "POST" | "PATCH" | "DELETE") {
  const origin = request.headers.get("origin");
  if (method !== "GET" && origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const session = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("mealhrs_session="));
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if ((method === "POST" || method === "PATCH") && !request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "JSON request required" }, { status: 415 });
  try {
    const body = method === "POST" || method === "PATCH" ? await request.text() : undefined;
    if (body && body.length > 65_536) return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const base = (process.env.API_URL || "http://127.0.0.1:4000").replace(/\/+$/, "");
    const upstream = await fetch(`${base}${path}`, { method, headers: { Cookie: session, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body } : {}), cache: "no-store" });
    return new NextResponse(await upstream.text(), { status: upstream.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch { return NextResponse.json({ error: "Weekly meal plans are temporarily unavailable" }, { status: 503 }); }
}
