import type { NextConfig } from "next";

const apiOrigin = new URL(process.env.RAG_LAB_API_URL ?? "http://127.0.0.1:3001").origin;

const config: NextConfig = {
  agentRules: false,
  // Request-scoped evaluations may take up to thirteen minutes to settle.
  experimental: { agentUpgrade: false, proxyTimeout: 14 * 60_000 },
  async rewrites() {
    return [{ source: "/api/projects/:path*", destination: apiOrigin + "/projects/:path*" }];
  },
};

export default config;
