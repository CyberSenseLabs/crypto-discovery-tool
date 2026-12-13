import { describe, expect, test } from "vitest";
import { isApiPath, isPublicPath } from "@/lib/auth/routes";

describe("isPublicPath", () => {
  test.each(["/", "/sign-in", "/sign-in/factor-one", "/sign-up", "/sign-up/verify"])(
    "%s is public",
    (path) => expect(isPublicPath(path)).toBe(true),
  );

  test.each([
    "/connect",
    "/scan",
    "/results",
    "/report",
    "/api/scan",
    "/api/aws/verify",
    "/sign-in-other",
    "/sign-up2",
    "/anything/else",
  ])("%s is protected", (path) => expect(isPublicPath(path)).toBe(false));
});

describe("isApiPath", () => {
  test("matches only the /api tree", () => {
    expect(isApiPath("/api")).toBe(true);
    expect(isApiPath("/api/scan")).toBe(true);
    expect(isApiPath("/apiary")).toBe(false);
    expect(isApiPath("/connect")).toBe(false);
  });
});
