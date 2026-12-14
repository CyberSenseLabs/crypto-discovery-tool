import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import {
  AssumeRoleCommand,
  GetCallerIdentityCommand,
  STSClient,
} from "@aws-sdk/client-sts";

const provider = vi.fn((init: { roleArn: string }) => async () => ({
  roleArn: init.roleArn,
  accessKeyId: "test-tool-key-id",
  secretAccessKey: "test-tool-secret",
  sessionToken: "test-tool-token",
}));
vi.mock("@vercel/oidc-aws-credentials-provider", () => ({
  awsCredentialsProvider: (init: { roleArn: string }) => provider(init),
}));

import {
  AccountMismatchError,
  AssumeRoleFailedError,
  AwsNotConfiguredError,
  InvalidRoleArnError,
  assumeCustomerRole,
  roleSessionName,
  verifyCustomerRole,
} from "@/lib/aws/session";

const sts = mockClient(STSClient);
const TOOL_ROLE = "arn:aws:iam::111111111111:role/CryptoDiscoveryTool";
const ROLE = "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly";
const input = { userId: "user_a", roleArn: ROLE, externalId: "a".repeat(64) };

beforeEach(() => {
  sts.reset();
  provider.mockClear();
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("AWS_ROLE_ARN", TOOL_ROLE);
  sts.on(AssumeRoleCommand).resolves({
    Credentials: {
      AccessKeyId: "test-customer-key-id",
      SecretAccessKey: "test-customer-secret",
      SessionToken: "test-customer-token",
      Expiration: new Date(),
    },
  });
  sts.on(GetCallerIdentityCommand).resolves({ Account: "123456789012" });
});
afterEach(() => vi.unstubAllEnvs());

describe("assumeCustomerRole", () => {
  test("uses the tool's OIDC role and the caller's external ID", async () => {
    await assumeCustomerRole(input);
    expect(provider).toHaveBeenCalledWith({ roleArn: TOOL_ROLE });
    const calls = sts.commandCalls(AssumeRoleCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input).toEqual({
      RoleArn: ROLE,
      ExternalId: "a".repeat(64),
      RoleSessionName: roleSessionName("user_a"),
      DurationSeconds: 900,
    });
  });

  test("the session name does not contain the Clerk user ID", () => {
    expect(roleSessionName("user_a")).toMatch(/^lattice-[0-9a-f]{16}$/);
    expect(roleSessionName("user_a")).not.toContain("user_a");
    expect(roleSessionName("user_a")).not.toBe(roleSessionName("user_b"));
  });

  test("refuses any role that is not CryptoDiscoveryReadOnly", async () => {
    await expect(
      assumeCustomerRole({ ...input, roleArn: "arn:aws:iam::123456789012:role/Admin" }),
    ).rejects.toBeInstanceOf(InvalidRoleArnError);
    expect(sts.commandCalls(AssumeRoleCommand)).toHaveLength(0);
  });

  test("fails closed when the tool role is not configured", async () => {
    vi.stubEnv("AWS_ROLE_ARN", "");
    await expect(assumeCustomerRole(input)).rejects.toBeInstanceOf(AwsNotConfiguredError);
    expect(sts.commandCalls(AssumeRoleCommand)).toHaveLength(0);
  });

  test("hides the AWS error text when the role cannot be assumed", async () => {
    sts.on(AssumeRoleCommand).rejects(new Error(`not authorized on ${ROLE}`));
    const error = await assumeCustomerRole(input).catch((e) => e);
    expect(error).toBeInstanceOf(AssumeRoleFailedError);
    expect(error.message).not.toContain("123456789012");
  });
});

describe("verifyCustomerRole", () => {
  test("returns the account AWS reports", async () => {
    await expect(verifyCustomerRole(input)).resolves.toEqual({
      accountId: "123456789012",
      mode: "live",
    });
  });

  test("rejects a role that answers from another account", async () => {
    sts.on(GetCallerIdentityCommand).resolves({ Account: "999999999999" });
    await expect(verifyCustomerRole(input)).rejects.toBeInstanceOf(AccountMismatchError);
  });

  test.each(["preview", "development", ""])(
    "makes no AWS call when VERCEL_ENV is %j",
    async (env) => {
      vi.stubEnv("VERCEL_ENV", env);
      await expect(verifyCustomerRole(input)).resolves.toEqual({
        accountId: "123456789012",
        mode: "mock",
      });
      expect(sts.calls()).toHaveLength(0);
      expect(provider).not.toHaveBeenCalled();
    },
  );
});
