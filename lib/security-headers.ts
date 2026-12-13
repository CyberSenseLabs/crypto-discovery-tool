/**
 * Static security headers applied to every response by vercel.ts
 * (BUILD_SPEC section 11).
 *
 * The Content-Security-Policy is not here: it needs a per-request nonce, so it is
 * set in proxy.ts, which also adds the fixed directives in `cspDirectives` below.
 */
export const securityHeaders: { key: string; value: string }[] = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

/** Directives added to the nonce-based policy that Clerk builds in proxy.ts. */
export const cspDirectives = {
  "base-uri": ["'self'"],
  "frame-ancestors": ["'none'"],
  "object-src": ["'none'"],
  "font-src": ["'self'"],
  // Clerk's components draw small inline SVG images.
  "img-src": ["data:"],
} as const;
