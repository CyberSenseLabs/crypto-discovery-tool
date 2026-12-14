import type { NextConfig } from "next";

// Cache Components is left off on purpose: every page is rendered per request so
// that the Content-Security-Policy nonce set in proxy.ts reaches every script tag.
const nextConfig: NextConfig = {
  // These routes read a bundled file at run time.
  outputFileTracingIncludes: {
    "/api/aws/template": ["./policies/cloudformation-role.yaml"],
    "/api/scan": ["./lib/rules/default.yaml"],
    "/api/scan/start": ["./lib/rules/default.yaml"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
