import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/session-cookie";

const PROTECTED = [/^\/vendor(\/|$)/, /^\/admin(\/|$)/, /^\/checkout$/, /^\/orders(\/|$)/, /^\/profile(\/|$)/];

export const isProtectedPath = (pathname: string) => PROTECTED.some((pattern) => pattern.test(pathname));

/**
 * EG-15 / M-2: scripts run only with this request's nonce ('strict-dynamic' lets Next's nonced bootstrap load
 * its chunks); no 'unsafe-inline' for scripts. style-src keeps 'unsafe-inline' because the UI and Next/Radix set
 * inline style attributes, which nonces cannot cover (and a nonce in style-src would disable 'unsafe-inline').
 */
export function buildContentSecurityPolicy(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.paystack.com",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * UX-only gate: send visitors without a session cookie to sign-in. Pages and layouts still verify the
 * session server-side with GET /v1/auth/me (see src/lib/session.ts). Mock mode has a preview session.
 * Also sets a fresh CSP nonce per request; Next reads it from the request's CSP header and applies it.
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
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV !== "production");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-mealhrs-path", path);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|avif|ico|css|js)$).*)"],
};
