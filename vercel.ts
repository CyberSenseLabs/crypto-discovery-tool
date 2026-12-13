import { routes, type VercelConfig } from "@vercel/config/v1";
import { securityHeaders } from "./lib/security-headers.ts";

export const config: VercelConfig = {
  framework: "nextjs",
  // Functions run in Sydney (BUILD_SPEC section 4).
  regions: ["syd1"],
  headers: [routes.header("/(.*)", securityHeaders)],
};
