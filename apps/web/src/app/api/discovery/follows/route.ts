import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const session = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("mealhrs_session="));
  if (!session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  try {
    const base = (process.env.API_URL || "http://127.0.0.1:4000").replace(/\/+$/, "");
    const response = await fetch(`${base}/v1/discovery/followed-vendors`, { headers: { Cookie: session }, cache: "no-store" });
    return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Following is temporarily unavailable" }, { status: 503 });
  }
}
