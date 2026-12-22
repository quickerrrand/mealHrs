import { NextResponse } from "next/server";

type Context = Readonly<{ params: Promise<{ postId: string; action: string[] }> }>;

async function forward(request: Request, context: Context, method: "GET" | "POST" | "PUT" | "DELETE") {
  const { postId, action } = await context.params;
  const validId = (value: string) => /^[A-Za-z0-9_-]{1,128}$/.test(value);
  const route = action.length === 1 && (action[0] === "social" || action[0] === "like" || action[0] === "comments")
    ? action[0]
    : action.length === 3 && action[0] === "comments" && validId(action[1] ?? "") && action[2] === "reaction"
      ? `comments/${action[1]}/reaction`
      : null;
  const validMethod = route === "social" ? method === "GET"
    : route === "like" ? method === "PUT" || method === "DELETE"
      : route === "comments" ? method === "POST"
        : route?.endsWith("/reaction") ? method === "PUT" || method === "DELETE" : false;
  if (!validId(postId) || !route || !validMethod) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const origin = request.headers.get("origin");
  if (method !== "GET" && origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const session = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("mealhrs_session="));
  if (method !== "GET" && !session) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const body = method === "POST" || method === "PUT" && route !== "like" ? await request.text() : undefined;
  if (body && body.length > 2048) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  try {
    const base = (process.env.API_URL || "http://127.0.0.1:4000").replace(/\/+$/, "");
    const response = await fetch(`${base}/v1/discovery/posts/${postId}/${route}`, {
      method,
      headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body } : {}),
      cache: "no-store",
    });
    return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Food story interactions are temporarily unavailable" }, { status: 503 });
  }
}

export function GET(request: Request, context: Context) { return forward(request, context, "GET"); }
export function POST(request: Request, context: Context) { return forward(request, context, "POST"); }
export function PUT(request: Request, context: Context) { return forward(request, context, "PUT"); }
export function DELETE(request: Request, context: Context) { return forward(request, context, "DELETE"); }
