import { NextResponse } from "next/server";

const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000").replace(/\/+$/, "");

export async function proxyAuth(request: Request, action: "register" | "login" | "me" | "logout") {
  try {
    const sessionCookie = request.headers.get("cookie")?.split(";").map((item) => item.trim()).find((item) => item.startsWith("mealhrs_session="));
    const upstream = await fetch(`${apiUrl}/v1/auth/${action}`, {
      method: action === "me" ? "GET" : "POST",
      headers: {
        ...(action === "login" || action === "register" ? { "content-type": "application/json" } : {}),
        ...(sessionCookie ? { cookie: sessionCookie } : {}),
      },
      ...(action === "login" || action === "register" ? { body: await request.text() } : {}),
      cache: "no-store",
    });
    const response = new NextResponse(upstream.status === 204 ? null : await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") || "application/json", "cache-control": "no-store" },
    });
    for (const cookie of upstream.headers.getSetCookie()) {
      response.headers.append("set-cookie", cookie.replace(/;\s*Domain=[^;]*/i, ""));
    }
    return response;
  } catch {
    return NextResponse.json({ message: "Authentication is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
