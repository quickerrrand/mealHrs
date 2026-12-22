import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: [
    "@mealhrs/contracts",
    "@mealhrs/domain",
    "@mealhrs/mocks",
    "@mealhrs/ui",
  ],
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  images: {
    remotePatterns: process.env.MEDIA_ALLOWED_HOST
      ? [{ protocol: "https", hostname: process.env.MEDIA_ALLOWED_HOST, pathname: "/**" }]
      : [],
  },
};

export default nextConfig;
