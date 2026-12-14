import { describe, expect, test, vi } from "vitest";
import {
  AssumeRoleCommand,
  GetCallerIdentityCommand,
  GetSessionTokenCommand,
  STSClient,
} from "@aws-sdk/client-sts";
import { createReadOnlyClient } from "@/lib/aws/client-factory";
import {
  ALLOWED_OPERATIONS,
  ALLOWED_PREFIXES,
  ReadOnlyViolationError,
  assertReadOnly,
} from "@/lib/aws/read-only-guard";
import policy from "@/policies/aws-readonly-policy.json";

function guardedSts() {
  // Any attempt to reach the network lands here.
  const handle = vi.fn().mockRejectedValue(new Error("network reached"));
  const client = createReadOnlyClient(STSClient, {
    region: "ap-southeast-2",
    credentials: {
      accessKeyId: "test-access-key-id",
      secretAccessKey: "test-secret",
      sessionToken: "test-token",
    },
    requestHandler: { handle } as never,
    maxAttempts: 1,
  });
  return { client, handle };
}

describe("read-only guard on a client from the factory", () => {
  test("a write command throws before any network call", async () => {
    const { client, handle } = guardedSts();
    await expect(
      client.send(
        new AssumeRoleCommand({
          RoleArn: "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly",
          RoleSessionName: "test",
        }),
      ),
    ).rejects.toBeInstanceOf(ReadOnlyViolationError);
    expect(handle).not.toHaveBeenCalled();
  });

  test("a Get command that is not on the list is also blocked", async () => {
    const { client, handle } = guardedSts();
    await expect(client.send(new GetSessionTokenCommand({}))).rejects.toBeInstanceOf(
      ReadOnlyViolationError,
    );
    expect(handle).not.toHaveBeenCalled();
  });

  test("a listed read command passes the guard and reaches the network", async () => {
    const { client, handle } = guardedSts();
    await expect(client.send(new GetCallerIdentityCommand({}))).rejects.toThrow(
      "network reached",
    );
    expect(handle).toHaveBeenCalledOnce();
  });
});

describe("assertReadOnly", () => {
  test.each([
    ["KMSClient", "DecryptCommand"],
    ["KMSClient", "GenerateDataKeyCommand"],
    ["KMSClient", "ScheduleKeyDeletionCommand"],
    ["SecretsManagerClient", "GetSecretValueCommand"],
    ["ACMClient", "ExportCertificateCommand"],
    ["ACMClient", "GetCertificateCommand"],
    ["S3Client", "GetObjectCommand"],
    ["S3Client", "PutBucketEncryptionCommand"],
    ["S3Client", "DeleteBucketCommand"],
    ["SSMClient", "GetParameterCommand"],
    ["EC2Client", "TerminateInstancesCommand"],
    ["STSClient", "AssumeRoleCommand"],
    ["UnknownClient", "ListThingsCommand"],
    ["", ""],
  ])("blocks %s %s", (client, command) => {
    expect(() => assertReadOnly(client, command)).toThrow(ReadOnlyViolationError);
  });

  test("every listed operation starts with an allowed prefix", () => {
    for (const [client, operations] of Object.entries(ALLOWED_OPERATIONS)) {
      for (const operation of operations) {
        expect(
          ALLOWED_PREFIXES.some((p) => operation.startsWith(p)),
          `${client} ${operation}`,
        ).toBe(true);
        expect(() => assertReadOnly(client, `${operation}Command`)).not.toThrow();
      }
    }
  });

  test("AssumeRole passes only when explicitly allowed, as session.ts does", () => {
    expect(() =>
      assertReadOnly("STSClient", "AssumeRoleCommand", { allow: ["AssumeRoleCommand"] }),
    ).not.toThrow();
  });

  test("the IAM policy grants no action outside the read prefixes", () => {
    for (const action of policy.Statement[0].Action) {
      // apigateway:GET is IAM's spelling of API Gateway's read verb.
      expect(action.split(":")[1]).toMatch(/^(List|Describe|Get|Lookup|GET)/);
    }
  });
});
