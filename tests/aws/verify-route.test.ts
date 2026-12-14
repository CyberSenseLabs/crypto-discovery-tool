import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import {
  AssumeRoleCommand,
  GetCallerIdentityCommand,
  STSClient,
} from "@aws-sdk/client-sts";

// Two users, each with their own external ID in Clerk private metadata.
const EXTERNAL_IDS: Record<string, string> = {
  user_a: "a".repeat(64),
  user_b: "b".repeat(64),
};
const metadata: Record<string, Record<string, unknown>> = {};
let currentUser: string | null = null;

const updateUserMetadata = vi.fn(async (userId: string, params: { privateMetadata: { aws: object } }) => {
  metadata[userId] = {
    aws: { ...(metadata[userId]?.aws as object), ...params.privateMetadata.aws },
  };
});
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: currentUser }),
  clerkClient: async () => ({
    users: {
      getUser: async (userId: string) => ({ privateMetadata: metadata[userId] ?? {} }),
      updateUserMetadata,
    },
  }),
}));
vi.mock("@vercel/oidc-aws-credentials-provider", () => ({
  awsCredentialsProvider: () => async () => ({
    accessKeyId: "test-tool-key-id",
    secretAccessKey: "test-tool-secret",
    sessionToken: "test-tool-token",
  }),
}));

import { POST } from "@/app/api/aws/verify/route";

const sts = mockClient(STSClient);
const ROLE = "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly";

function post(body: unknown) {
  return POST(
    new Request("https://example.test/api/aws/verify", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

let logged: string[] = [];

beforeEach(() => {
  sts.reset();
  updateUserMetadata.mockClear();
  for (const key of Object.keys(metadata)) delete metadata[key];
  for (const [user, externalId] of Object.entries(EXTERNAL_IDS)) {
    metadata[user] = { aws: { externalId } };
  }
  currentUser = "user_a";
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("AWS_ROLE_ARN", "arn:aws:iam::111111111111:role/CryptoDiscoveryTool");
  sts.on(AssumeRoleCommand).resolves({
    Credentials: {
      AccessKeyId: "test-customer-key-id",
      SecretAccessKey: "test-customer-secret",
      SessionToken: "test-customer-token",
      Expiration: new Date(),
    },
  });
  sts.on(GetCallerIdentityCommand).resolves({ Account: "123456789012" });
  logged = [];
  vi.spyOn(console, "log").mockImplementation((line) => void logged.push(String(line)));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const assumedWith = () =>
  sts.commandCalls(AssumeRoleCommand).map((c) => c.args[0].input.ExternalId);

describe("POST /api/aws/verify", () => {
  test("returns 401 without a session and makes no AWS call", async () => {
    currentUser = null;
    const response = await post({ roleArn: ROLE });
    expect(response.status).toBe(401);
    expect(sts.calls()).toHaveLength(0);
  });

  test("verifies the role and saves its ARN for the user", async () => {
    const response = await post({ roleArn: ROLE });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accountId: "123456789012", mode: "live" });
    expect(updateUserMetadata).toHaveBeenCalledWith("user_a", {
      privateMetadata: { aws: { roleArn: ROLE } },
    });
    expect(metadata.user_a.aws).toEqual({ externalId: "a".repeat(64), roleArn: ROLE });
  });

  test.each([
    [{ roleArn: "arn:aws:iam::123456789012:role/Admin" }],
    [{ roleArn: 42 }],
    [{}],
    ["not json"],
  ])("rejects %j with 400 and makes no AWS call", async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(sts.calls()).toHaveLength(0);
  });

  test("answers 403 without leaking detail when the role cannot be assumed", async () => {
    sts.on(AssumeRoleCommand).rejects(new Error(`AccessDenied on ${ROLE}`));
    const response = await post({ roleArn: ROLE });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "assume_role_failed" });
    expect(updateUserMetadata).not.toHaveBeenCalled();
  });
});

describe("tenant isolation", () => {
  test("an external ID sent by the client is ignored", async () => {
    await post({ roleArn: ROLE, externalId: "b".repeat(64), ExternalId: "evil" });
    expect(assumedWith()).toEqual(["a".repeat(64)]);
  });

  test("each user's request uses only that user's external ID", async () => {
    await post({ roleArn: ROLE });
    currentUser = "user_b";
    await post({ roleArn: ROLE });
    expect(assumedWith()).toEqual(["a".repeat(64), "b".repeat(64)]);
  });

  test("a user with no external ID cannot trigger an assume-role", async () => {
    currentUser = "user_c";
    const response = await post({ roleArn: ROLE, externalId: "a".repeat(64) });
    expect(response.status).toBe(409);
    expect(sts.calls()).toHaveLength(0);
  });
});

describe("logs", () => {
  test("record who and which account, never ARNs, external IDs or credentials", async () => {
    await post({ roleArn: ROLE });
    sts.on(AssumeRoleCommand).rejects(new Error(`AccessDenied on ${ROLE}`));
    await post({ roleArn: ROLE });

    expect(logged).toHaveLength(2);
    const [ok, failed] = logged.map((line) => JSON.parse(line));
    expect(ok).toMatchObject({ event: "aws.verify", userId: "user_a", accountId: "123456789012", outcome: "ok" });
    expect(failed).toMatchObject({ outcome: "error", errorClass: "AssumeRoleFailedError" });

    const all = logged.join("\n");
    for (const secret of ["arn:aws", "CryptoDiscoveryReadOnly", "a".repeat(64), "test-customer", "test-tool", "AccessDenied"]) {
      expect(all).not.toContain(secret);
    }
  });
});
