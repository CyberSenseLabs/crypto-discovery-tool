import type { NextConfig } from "next";

// Cache Components is left off on purpose: every page is rendered per request so
// that the Content-Security-Policy nonce set in proxy.ts reaches every script tag.
const nextConfig: NextConfig = {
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
