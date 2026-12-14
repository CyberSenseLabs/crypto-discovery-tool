import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { issueScanPermit, readScanPermit } from "@/lib/scan/token";

beforeEach(() => vi.stubEnv("CLERK_SECRET_KEY", "sk_test_for_unit_tests_only"));
afterEach(() => vi.unstubAllEnvs());

describe("scan permit", () => {
  const now = 1_800_000_000_000;

  test("round-trips for the user it was issued to", () => {
    const token = issueScanPermit("user_a", "123456789012", now);
    expect(readScanPermit(token, "user_a", now + 1000)).toEqual({
      userId: "user_a",
      accountId: "123456789012",
      expiresAt: now + 30 * 60 * 1000,
    });
  });

  test("is rejected for another user, after expiry, or when altered", () => {
    const token = issueScanPermit("user_a", "123456789012", now);
    expect(readScanPermit(token, "user_b", now)).toBeNull();
    expect(readScanPermit(token, "user_a", now + 30 * 60 * 1000)).toBeNull();
    expect(readScanPermit(token.slice(0, -2) + "xx", "user_a", now)).toBeNull();
    expect(readScanPermit(`${token}.extra`, "user_a", now)).toBeNull();
    expect(readScanPermit(null, "user_a", now)).toBeNull();
  });

  test("a permit signed with a different secret is rejected", () => {
    const token = issueScanPermit("user_a", "123456789012", now);
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_a_different_secret");
    expect(readScanPermit(token, "user_a", now)).toBeNull();
  });

  test("does not contain the signing secret", () => {
    const token = issueScanPermit("user_a", "123456789012", now);
    expect(token).not.toContain("sk_test");
    expect(Buffer.from(token.split(".")[0], "base64url").toString()).not.toContain("sk_test");
  });
});
