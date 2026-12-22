// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { buildContentSecurityPolicy, proxy } from "./proxy";

describe("proxy CSP (EG-15)", () => {
  it("allows scripts only with the request nonce, never 'unsafe-inline'", () => {
    const csp = buildContentSecurityPolicy("abc123", false);
    const scriptSrc = csp.split("; ").find((directive) => directive.startsWith("script-src"));
    expect(scriptSrc).toBe("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(buildContentSecurityPolicy("abc123", true)).toContain("'unsafe-eval'");
  });

  it("sets a fresh nonce per request on the response and forwards it to Next", () => {
    const first = proxy(new NextRequest("http://localhost/discover"));
    const second = proxy(new NextRequest("http://localhost/discover"));
    const nonceOf = (csp: string | null) => csp?.match(/'nonce-([^']+)'/)?.[1];
    const firstNonce = nonceOf(first.headers.get("content-security-policy"));
    expect(firstNonce).toBeTruthy();
    expect(firstNonce).not.toBe(nonceOf(second.headers.get("content-security-policy")));
    // NextResponse.next({ request: { headers } }) exposes overridden request headers to the renderer.
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(firstNonce);
    expect(first.headers.get("x-middleware-request-content-security-policy")).toContain(`'nonce-${firstNonce}'`);
  });
});
