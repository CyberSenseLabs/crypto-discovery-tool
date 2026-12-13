import { describe, expect, test } from "vitest";
import { cspDirectives, securityHeaders } from "@/lib/security-headers";
import { config } from "@/vercel";

const header = (key: string) =>
  securityHeaders.find((h) => h.key === key)?.value;

describe("security headers", () => {
  test("include the static headers required by the spec", () => {
    expect(header("Strict-Transport-Security")).toMatch(/max-age=\d{8,}/);
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBeDefined();
    expect(header("X-Frame-Options")).toBe("DENY");
  });

  test("are applied to every path by vercel.ts", () => {
    expect(config.headers).toEqual([
      { source: "/(.*)", headers: securityHeaders },
    ]);
  });

  test("CSP additions forbid framing and plugins", () => {
    expect(cspDirectives["frame-ancestors"]).toEqual(["'none'"]);
    expect(cspDirectives["object-src"]).toEqual(["'none'"]);
  });
});

describe("vercel.ts", () => {
  test("pins functions to Sydney", () => {
    expect(config.regions).toEqual(["syd1"]);
  });
});
