import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/session-cookie";

const PROTECTED = [/^\/vendor(\/|$)/, /^\/admin(\/|$)/, /^\/checkout$/, /^\/orders(\/|$)/, /^\/profile(\/|$)/];

export const isProtectedPath = (pathname: string) => PROTECTED.some((pattern) => pattern.test(pathname));

/**
 * UX-only gate: send visitors without a session cookie to sign-in. Pages and layouts still verify the
 * session server-side with GET /v1/auth/me (see src/lib/session.ts). Mock mode has a preview session.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const path = `${pathname}${search}`;
  if (
    process.env.NEXT_PUBLIC_USE_HTTP_API === "true" &&
    isProtectedPath(pathname) &&
    !request.cookies.has(SESSION_COOKIE)
  ) {
    const url = new URL("/auth", request.url);
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-mealhrs-path", path);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|avif|ico|css|js)$).*)"],
};
