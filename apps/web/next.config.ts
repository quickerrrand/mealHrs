import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";

const isDev = process.env.NODE_ENV !== "production";

// EG-15: the Content-Security-Policy (per-request script nonce) is set in src/proxy.ts, not here.

const securityHeaders = [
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
