import type { NextConfig } from "next";

// Proxy /api/* to FastAPI so the browser sees a single origin and the
// HTTP-only session cookie works without cross-site cookie configuration.
const RAW_BACKEND = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
// Render's fromService hostport has no scheme; private-network traffic is plain HTTP.
const BACKEND_URL = /^https?:\/\//.test(RAW_BACKEND) ? RAW_BACKEND : `http://${RAW_BACKEND}`;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};

export default nextConfig;
