import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";

const isDev = process.env.NODE_ENV !== "production";

// M-2. Next.js inlines small bootstrap scripts and the UI uses inline styles, hence 'unsafe-inline'.
// shortcut: no CSP nonce; move script-src to a per-request nonce (proxy.ts) if inline scripts become a concern.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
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

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

export default function config(phase: string): NextConfig {
  // H-18: a production build or server must never fall back to fixture data.
  if ((phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER) && process.env.NEXT_PUBLIC_USE_HTTP_API !== "true") {
    throw new Error("NEXT_PUBLIC_USE_HTTP_API must be 'true' for production builds and servers.");
  }
  return {
    poweredByHeader: false,
    // Playwright drives `next dev` via 127.0.0.1; without this Next blocks its HMR socket and pages never hydrate.
    allowedDevOrigins: ["127.0.0.1"],
    reactStrictMode: true,
    transpilePackages: ["@mealhrs/contracts", "@mealhrs/domain", "@mealhrs/mocks", "@mealhrs/ui"],
    experimental: { optimizePackageImports: ["lucide-react"] },
    async headers() {
      return [{ source: "/:path*", headers: securityHeaders }];
    },
  };
}
