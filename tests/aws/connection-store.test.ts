import { beforeEach, describe, expect, test, vi } from "vitest";

let privateMetadata: Record<string, unknown> = {};
const updateUserMetadata = vi.fn();
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    users: { getUser: async () => ({ privateMetadata }), updateUserMetadata },
  }),
}));

import {
  generateExternalId,
  getExternalId,
  getOrCreateConnection,
} from "@/lib/aws/connection-store";

beforeEach(() => {
  privateMetadata = {};
  updateUserMetadata.mockClear();
});

describe("external ID", () => {
  test("is random, at least 128 bits, and within what STS accepts", () => {
    const id = generateExternalId();
    expect(id).toMatch(/^[0-9a-f]{64}$/); // 256 bits
    expect(id).toMatch(/^[\w+=,.@:/-]{2,1224}$/);
    expect(generateExternalId()).not.toBe(id);
  });

  test("is created on first visit and stored in private metadata", async () => {
    const connection = await getOrCreateConnection("user_a");
    expect(connection.roleArn).toBeNull();
    expect(updateUserMetadata).toHaveBeenCalledWith("user_a", {
      privateMetadata: { aws: { externalId: connection.externalId } },
    });
  });

  test("is never changed once it exists", async () => {
    privateMetadata = {
      aws: {
        externalId: "c".repeat(64),
        roleArn: "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly",
      },
    };
    await expect(getOrCreateConnection("user_a")).resolves.toEqual({
      externalId: "c".repeat(64),
      roleArn: "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly",
    });
    expect(updateUserMetadata).not.toHaveBeenCalled();
  });

  test("getExternalId never creates one", async () => {
    await expect(getExternalId("user_a")).resolves.toBeNull();
    expect(updateUserMetadata).not.toHaveBeenCalled();
  });
});
