import { beforeEach, describe, expect, test } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { CloudTrailClient, LookupEventsCommand } from "@aws-sdk/client-cloudtrail";
import {
  classifyKeyExchange,
  collectCloudTrail,
  principalOf,
  userAgentFamily,
} from "@/lib/aws/cloudtrail";
import { createClientProvider } from "@/lib/aws/clients";

const cloudtrail = mockClient(CloudTrailClient);
const clients = () =>
  createClientProvider({
    credentials: { accessKeyId: "test-id", secretAccessKey: "test-secret", sessionToken: "t" },
  });

const ROLE = "arn:aws:iam::123456789012:role/app";
function event(tls: object | undefined, overrides: Record<string, unknown> = {}) {
  return {
    EventSource: "kms.amazonaws.com",
    CloudTrailEvent: JSON.stringify({
      eventSource: "kms.amazonaws.com",
      userAgent: "aws-sdk-js/3.0.0",
      userIdentity: {
        type: "AssumedRole",
        arn: "arn:aws:sts::123456789012:assumed-role/app/i-0abc",
        sessionContext: { sessionIssuer: { arn: ROLE } },
      },
      requestParameters: { keyId: "should-never-be-reported" },
      tlsDetails: tls,
      ...overrides,
    }),
  };
}

beforeEach(() => cloudtrail.reset());

describe("CloudTrail aggregation", () => {
  test("groups by source, key exchange, TLS version, client and principal", async () => {
    cloudtrail
      .on(LookupEventsCommand)
      .resolvesOnce({
        Events: [
          event({ tlsVersion: "TLSv1.3", keyExchange: "X25519MLKEM768" }),
          event({ tlsVersion: "TLSv1.3", keyExchange: "X25519MLKEM768" }),
          event({ tlsVersion: "TLSv1.3", keyExchange: "x25519" }),
        ],
        NextToken: "next",
      })
      .resolvesOnce({
        Events: [
          event({ tlsVersion: "TLSv1.2" }),
          event(undefined), // no tlsDetails: skipped
          { CloudTrailEvent: "not json" },
        ],
      });

    const result = await collectCloudTrail({ region: "ap-southeast-2", clients: clients(), windowDays: 7 });

    expect(result.eventsRead).toBe(6);
    expect(result.eventsWithTls).toBe(4);
    expect(result.truncated).toBe(false);
    expect(result.rows).toEqual([
      {
        region: "ap-southeast-2",
        eventSource: "kms.amazonaws.com",
        keyExchange: "X25519MLKEM768",
        keyExchangeClass: "post_quantum",
        tlsVersion: "TLSv1.3",
        userAgentFamily: "AWS SDK for JavaScript",
        principal: ROLE,
        count: 2,
      },
      expect.objectContaining({ keyExchange: "x25519", keyExchangeClass: "classical", count: 1 }),
      expect.objectContaining({ keyExchange: null, keyExchangeClass: "not_logged", tlsVersion: "TLSv1.2", count: 1 }),
    ]);
    // Only aggregates leave the function: no request parameters, no session names.
    expect(JSON.stringify(result)).not.toMatch(/should-never-be-reported|i-0abc/);
  });

  test("uses the requested window and defaults to management events only", async () => {
    cloudtrail.on(LookupEventsCommand).resolves({ Events: [] });
    const now = new Date("2026-12-14T00:00:00Z");
    await collectCloudTrail({ region: "us-east-1", clients: clients(), windowDays: 7, now });
    const input = cloudtrail.commandCalls(LookupEventsCommand)[0].args[0].input;
    expect(input.EndTime).toEqual(now);
    expect(input.StartTime).toEqual(new Date("2026-12-07T00:00:00Z"));
  });

  test("stops at the event cap and says so", async () => {
    cloudtrail.on(LookupEventsCommand).resolves({
      Events: Array.from({ length: 50 }, () => event({ tlsVersion: "TLSv1.3", keyExchange: "x25519" })),
      NextToken: "more",
    });
    const result = await collectCloudTrail({
      region: "us-east-1",
      clients: clients(),
      windowDays: 7,
      maxEvents: 120,
    });
    expect(result.eventsRead).toBe(120);
    expect(result.truncated).toBe(true);
    expect(cloudtrail.commandCalls(LookupEventsCommand)).toHaveLength(3);
    expect(result.rows[0].count).toBe(120);
  });
});

describe("CloudTrail classification", () => {
  test("ML-KEM hybrids count as post-quantum", () => {
    expect(classifyKeyExchange("X25519MLKEM768")).toBe("post_quantum");
    expect(classifyKeyExchange("SecP256r1MLKEM768")).toBe("post_quantum");
    expect(classifyKeyExchange("X25519-MLKEM768")).toBe("post_quantum");
    expect(classifyKeyExchange("secp256r1")).toBe("classical");
    expect(classifyKeyExchange("ffdhe2048")).toBe("classical");
    expect(classifyKeyExchange(null)).toBe("not_logged");
  });

  test("Kyber is the pre-standard draft, not post-quantum", () => {
    expect(classifyKeyExchange("x25519_kyber768")).toBe("pre_standard");
    expect(classifyKeyExchange("X25519Kyber768Draft00")).toBe("pre_standard");
    expect(classifyKeyExchange("SecP256r1Kyber768Draft00")).toBe("pre_standard");
  });

  test("user agents are grouped into families", () => {
    expect(userAgentFamily("aws-cli/2.15.0 Python/3.11")).toBe("AWS CLI");
    expect(userAgentFamily("Boto3/1.34 Python/3.12 Botocore/1.34")).toBe("AWS SDK for Python");
    expect(userAgentFamily("aws-sdk-java/2.25.0")).toBe("AWS SDK for Java");
    expect(userAgentFamily("console.amazonaws.com")).toBe("AWS console");
    expect(userAgentFamily("rds.amazonaws.com")).toBe("AWS service");
    expect(userAgentFamily("APN/1.0 HashiCorp/1.0 Terraform/1.7.0")).toBe("Terraform");
    expect(userAgentFamily("custom-tool/9.1 (linux)")).toBe("custom-tool");
    expect(userAgentFamily(undefined)).toBe("unknown");
  });

  test("principals drop session names", () => {
    expect(principalOf({ type: "Root" })).toBe("root");
    expect(principalOf({ type: "AWSService", invokedBy: "elasticloadbalancing.amazonaws.com" })).toBe(
      "elasticloadbalancing.amazonaws.com",
    );
    expect(principalOf({ type: "IAMUser", arn: "arn:aws:iam::123456789012:user/ci" })).toBe(
      "arn:aws:iam::123456789012:user/ci",
    );
    expect(principalOf(undefined)).toBe("unknown");
  });
});
