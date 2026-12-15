import { beforeEach, describe, expect, test } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import {
  DescribeKeyCommand,
  KMSClient,
  ListAliasesCommand,
  ListKeysCommand,
} from "@aws-sdk/client-kms";
import { ACMClient, ListCertificatesCommand } from "@aws-sdk/client-acm";
import { DescribeVpnConnectionsCommand, EC2Client } from "@aws-sdk/client-ec2";
import {
  DescribeListenersCommand,
  DescribeLoadBalancersCommand,
  DescribeSSLPoliciesCommand,
  ElasticLoadBalancingV2Client,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import { createClientProvider } from "@/lib/aws/clients";
import { apiGatewayMinimumVersion } from "@/lib/aws/collectors/apigateway";
import { acmCollector } from "@/lib/aws/collectors/acm";
import { cloudFrontMinimumVersion } from "@/lib/aws/collectors/cloudfront";
import { elbv2Collector } from "@/lib/aws/collectors/elbv2";
import { mlKemRequired, vpnCollector } from "@/lib/aws/collectors/vpn";
import { FIXTURE_REGIONS, fixtureResponder } from "@/lib/aws/fixtures";
import {
  ELB_POLICIES_WITH_POST_QUANTUM,
  TLS_POLICY_GROUPS_CHECKED_ON,
  elbPostQuantumGroups,
} from "@/lib/aws/tls-policies";
import { kmsAlgorithm, kmsCollector } from "@/lib/aws/collectors/kms";
import { rdsCaAlgorithm } from "@/lib/aws/collectors/rds";
import {
  certificateKeyAlgorithm,
  lowestTlsVersion,
  mapLimit,
  type CollectorContext,
} from "@/lib/aws/collectors/shared";
import { gapReason } from "@/lib/aws/errors";

const kms = mockClient(KMSClient);
const acm = mockClient(ACMClient);

const ctx = (): CollectorContext => ({
  accountId: "123456789012",
  region: "ap-southeast-2",
  observedAt: "2026-12-14T00:00:00.000Z",
  clients: createClientProvider({
    credentials: { accessKeyId: "test-id", secretAccessKey: "test-secret", sessionToken: "t" },
  }),
});

const awsError = (name: string, status?: number) =>
  Object.assign(new Error("message with arn:aws:kms:secret-detail"), {
    name,
    $metadata: { httpStatusCode: status },
  });

beforeEach(() => {
  kms.reset();
  acm.reset();
});

describe("KMS collector", () => {
  const arn = (id: string) => `arn:aws:kms:ap-southeast-2:123456789012:key/${id}`;

  test("follows pagination and names keys by alias", async () => {
    kms
      .on(ListKeysCommand)
      .resolvesOnce({ Keys: [{ KeyId: "k1" }], NextMarker: "m", Truncated: true })
      .resolvesOnce({ Keys: [{ KeyId: "k2" }] });
    kms.on(ListAliasesCommand).resolves({ Aliases: [{ AliasName: "alias/pay", TargetKeyId: "k1" }] });
    kms.on(DescribeKeyCommand, { KeyId: "k1" }).resolves({
      KeyMetadata: { KeyId: "k1", Arn: arn("k1"), KeySpec: "RSA_4096", KeyUsage: "SIGN_VERIFY", KeyManager: "CUSTOMER" },
    });
    kms.on(DescribeKeyCommand, { KeyId: "k2" }).resolves({
      KeyMetadata: { KeyId: "k2", Arn: arn("k2"), KeySpec: "ML_KEM_768", KeyUsage: "ENCAPSULATE_DECAPSULATE", KeyManager: "CUSTOMER" },
    });

    const { findings, skipped } = await kmsCollector.run(ctx());
    expect(skipped).toBe(0);
    expect(findings.find((f) => f.resourceArn === arn("k1"))).toMatchObject({
      resourceName: "alias/pay",
      assetType: "key",
      purpose: "signature",
      algorithm: "RSA",
      parameter: "4096",
      managedBy: "customer",
      evidence: "kms:DescribeKey",
    });
    expect(findings.find((f) => f.resourceArn === arn("k2"))).toMatchObject({
      resourceName: "k2",
      purpose: "key_exchange",
      algorithm: "ML-KEM",
      parameter: "768",
    });
  });

  test("a key that cannot be described is skipped; missing aliases are tolerated", async () => {
    kms.on(ListKeysCommand).resolves({ Keys: [{ KeyId: "k1" }, { KeyId: "k2" }] });
    kms.on(ListAliasesCommand).rejects(awsError("AccessDeniedException", 403));
    kms.on(DescribeKeyCommand, { KeyId: "k1" }).rejects(awsError("AccessDeniedException", 403));
    kms.on(DescribeKeyCommand, { KeyId: "k2" }).resolves({
      KeyMetadata: { KeyId: "k2", Arn: arn("k2"), KeySpec: "SYMMETRIC_DEFAULT", KeyUsage: "ENCRYPT_DECRYPT", KeyManager: "AWS" },
    });

    const { findings, skipped } = await kmsCollector.run(ctx());
    expect(skipped).toBe(1);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ algorithm: "AES", parameter: "256", managedBy: "aws" });
  });

  test("a denied list call fails the collector so the scan records a gap", async () => {
    kms.on(ListKeysCommand).rejects(awsError("AccessDeniedException", 403));
    await expect(kmsCollector.run(ctx())).rejects.toThrow();
  });
});

describe("ACM collector", () => {
  test("asks for every key type, not just the RSA default", async () => {
    acm.on(ListCertificatesCommand).resolves({ CertificateSummaryList: [] });
    await acmCollector.run(ctx());
    const input = acm.commandCalls(ListCertificatesCommand)[0].args[0].input;
    expect(input.Includes?.keyTypes).toEqual(
      expect.arrayContaining(["EC_prime256v1", "EC_secp384r1", "RSA_4096"]),
    );
  });
});

describe("load balancer key exchange groups", () => {
  const elb = mockClient(ElasticLoadBalancingV2Client);
  beforeEach(() => elb.reset());

  test("the checked table separates hybrid policies from pure ML-KEM-1024", () => {
    expect(TLS_POLICY_GROUPS_CHECKED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(elbPostQuantumGroups("ELBSecurityPolicy-TLS13-1-3-PQ-2025-09")).toMatchObject({
      kind: "hybrid",
      groups: ["X25519MLKEM768", "SecP256r1MLKEM768", "SecP384r1MLKEM1024"],
    });
    expect(elbPostQuantumGroups("ELBSecurityPolicy-TLS13-1-3-CNSA2-INTEROP1-FIPS-PQ-2026-07")).toEqual({
      kind: "pure",
      groups: ["MLKEM1024"],
      fallback: ["secp384r1"],
    });
    expect(elbPostQuantumGroups("ELBSecurityPolicy-TLS13-1-2-2021-06")).toBeNull();
    expect(elbPostQuantumGroups(null)).toBeNull();
    // Every listed policy is one AWS names as post-quantum.
    for (const name of ELB_POLICIES_WITH_POST_QUANTUM) expect(name).toMatch(/^ELBSecurityPolicy-TLS13-.*-PQ-/);
  });

  test("the collector records the groups, which the API does not return", async () => {
    const lb = "arn:aws:elasticloadbalancing:ap-southeast-2:123456789012:loadbalancer/app/web/1";
    const listener = (port: number, SslPolicy: string) => ({
      ListenerArn: `${lb}/listener/${port}`,
      Port: port,
      Protocol: "HTTPS" as const,
      SslPolicy,
    });
    elb.on(DescribeLoadBalancersCommand).resolves({
      LoadBalancers: [{ LoadBalancerArn: lb, LoadBalancerName: "web", Scheme: "internet-facing", Type: "application" }],
    });
    elb.on(DescribeListenersCommand).resolves({
      Listeners: [
        listener(443, "ELBSecurityPolicy-TLS13-1-3-CNSA2-INTEROP1-FIPS-PQ-2026-07"),
        listener(8443, "ELBSecurityPolicy-TLS13-1-3-PQ-2025-09"),
        listener(9443, "ELBSecurityPolicy-TLS13-1-3-2021-06"),
      ],
    });
    elb.on(DescribeSSLPoliciesCommand).resolves({ SslPolicies: [] });

    const { findings } = await elbv2Collector.run(ctx());
    const byPort = Object.fromEntries(findings.map((f) => [f.details.port, f.details]));
    expect(byPort[443]).toMatchObject({
      postQuantumKeyExchange: "pure",
      postQuantumGroups: ["MLKEM1024"],
      classicalFallbackGroups: ["secp384r1"],
      groupsCheckedOn: TLS_POLICY_GROUPS_CHECKED_ON,
    });
    expect(byPort[8443]).toMatchObject({ postQuantumKeyExchange: "hybrid" });
    expect(byPort[9443]).toMatchObject({ postQuantumKeyExchange: null, postQuantumGroups: [], groupsCheckedOn: null });
  });

  test("the example scan's post-quantum listener policy is in the table", () => {
    const listeners = fixtureResponder(
      "ElasticLoadBalancingV2Client",
      "DescribeListeners",
      { LoadBalancerArn: "arn:aws:elasticloadbalancing:ap-southeast-2:123456789012:loadbalancer/app/public-web/1" },
      FIXTURE_REGIONS[0],
    ) as {
      Listeners: { SslPolicy?: string }[];
    };
    const named = listeners.Listeners.map((l) => l.SslPolicy).filter((n) => n?.includes("-PQ-"));
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) expect(elbPostQuantumGroups(name)).not.toBeNull();
  });
});

describe("VPN additional key exchange rounds", () => {
  const ec2 = mockClient(EC2Client);
  beforeEach(() => ec2.reset());
  const round = (requirement: "required" | "optional", ...methods: number[]) => ({
    AdditionalKeyExchangeRound: 1,
    Requirement: requirement,
    KeyExchangeMethods: methods.map((Value) => ({ Value })),
  });

  test("ML-KEM is required only by a required round with nothing but ML-KEM methods", () => {
    expect(mlKemRequired([round("required", 37)])).toBe(true);
    expect(mlKemRequired([round("required", 36, 37)])).toBe(true);
    expect(mlKemRequired([round("optional", 37)])).toBe(false);
    // A required round that also permits a Diffie-Hellman group can skip ML-KEM.
    expect(mlKemRequired([round("required", 21, 37)])).toBe(false);
    expect(mlKemRequired([round("required")])).toBe(false);
    expect(mlKemRequired(undefined)).toBe(false);
  });

  test("the collector records phase 1 and phase 2 rounds separately", async () => {
    const tunnel = (phase1: object[], phase2: object[]) => ({
      PreSharedKey: "must-never-appear",
      IkeVersions: [{ Value: "ikev2" }],
      Phase1DHGroupNumbers: [{ Value: 20 }],
      Phase2DHGroupNumbers: [{ Value: 20 }],
      Phase1AdditionalKeyExchanges: phase1,
      Phase2AdditionalKeyExchanges: phase2,
    });
    ec2.on(DescribeVpnConnectionsCommand).resolves({
      VpnConnections: [
        {
          VpnConnectionId: "vpn-0123456789abcdef0",
          State: "available",
          Options: {
            TunnelOptions: [
              tunnel([round("required", 37)], [round("required", 37)]),
              tunnel([round("required", 36, 37)], [round("optional", 36)]),
            ],
          },
        },
      ],
    } as never);

    const { findings } = await vpnCollector.run(ctx());
    expect(findings[0].details).toMatchObject({
      additionalKeyExchanges: [37],
      phase1AdditionalKeyExchanges: [37],
      phase2AdditionalKeyExchanges: [37],
      phase1MlKemRequired: true,
      phase2MlKemRequired: true,
    });
    expect(findings[1].details).toMatchObject({
      additionalKeyExchanges: [36, 37],
      phase1AdditionalKeyExchanges: [36, 37],
      phase2AdditionalKeyExchanges: [36],
      phase1MlKemRequired: true,
      phase2MlKemRequired: false,
    });
    expect(JSON.stringify(findings)).not.toContain("must-never-appear");
  });
});

describe("algorithm naming", () => {
  test.each([
    ["SYMMETRIC_DEFAULT", "ENCRYPT_DECRYPT", "AES", "256"],
    ["RSA_2048", "SIGN_VERIFY", "RSA", "2048"],
    ["ECC_NIST_P384", "SIGN_VERIFY", "ECDSA", "P-384"],
    ["ECC_NIST_P256", "KEY_AGREEMENT", "ECDH", "P-256"],
    ["ECC_SECG_P256K1", "SIGN_VERIFY", "ECDSA", "secp256k1"],
    ["ECC_NIST_EDWARDS25519", "SIGN_VERIFY", "EdDSA", "Ed25519"],
    ["HMAC_384", "GENERATE_VERIFY_MAC", "HMAC", "SHA-384"],
    ["ML_DSA_87", "SIGN_VERIFY", "ML-DSA", "87"],
    ["ML_KEM_1024", "ENCAPSULATE_DECAPSULATE", "ML-KEM", "1024"],
    ["SM2", "SIGN_VERIFY", "SM2", null],
  ])("KMS %s for %s", (spec, usage, algorithm, parameter) => {
    expect(kmsAlgorithm(spec, usage)).toEqual({ algorithm, parameter });
  });

  test("certificate key algorithms", () => {
    expect(certificateKeyAlgorithm("RSA_2048")).toEqual({ algorithm: "RSA", parameter: "2048" });
    expect(certificateKeyAlgorithm("EC_secp384r1")).toEqual({ algorithm: "ECDSA", parameter: "P-384" });
    expect(certificateKeyAlgorithm("ML_DSA_65")).toEqual({ algorithm: "ML-DSA", parameter: "65" });
    expect(certificateKeyAlgorithm(undefined)).toEqual({ algorithm: null, parameter: null });
  });

  test("RDS certificate authorities", () => {
    expect(rdsCaAlgorithm("rds-ca-rsa4096-g1")).toEqual({ algorithm: "RSA", parameter: "4096" });
    expect(rdsCaAlgorithm("rds-ca-ecc384-g1")).toEqual({ algorithm: "ECDSA", parameter: "P-384" });
    expect(rdsCaAlgorithm("rds-ca-2019")).toEqual({ algorithm: "RSA", parameter: "2048" });
    expect(rdsCaAlgorithm("custom-ca")).toEqual({ algorithm: null, parameter: "custom-ca" });
  });

  test("minimum TLS versions from policy names", () => {
    expect(apiGatewayMinimumVersion("TLS_1_0")).toBe("TLSv1.0");
    expect(apiGatewayMinimumVersion("TLS_1_2")).toBe("TLSv1.2");
    expect(apiGatewayMinimumVersion("SecurityPolicy_TLS13_1_2_PQ_2025_09")).toBe("TLSv1.2");
    expect(apiGatewayMinimumVersion("SecurityPolicy_TLS13_1_3_2025_09")).toBe("TLSv1.3");
    expect(apiGatewayMinimumVersion("SecurityPolicy_TLS12_2018_EDGE")).toBe("TLSv1.2");
    expect(apiGatewayMinimumVersion("SecurityPolicy_TLS13_2025_EDGE")).toBe("TLSv1.3");
    expect(apiGatewayMinimumVersion(undefined)).toBeNull();
    expect(cloudFrontMinimumVersion("TLSv1.2_2021")).toBe("TLSv1.2");
    expect(cloudFrontMinimumVersion("TLSv1")).toBe("TLSv1");
    expect(lowestTlsVersion(["TLSv1.3", "TLSv1.1", "TLSv1.2"])).toBe("TLSv1.1");
    expect(lowestTlsVersion([])).toBeNull();
  });
});

describe("error handling helpers", () => {
  test("gap reasons come from the error class, never its message", () => {
    expect(gapReason(awsError("AccessDeniedException"))).toBe("access_denied");
    expect(gapReason(awsError("UnauthorizedOperation"))).toBe("access_denied");
    expect(gapReason(awsError("Whatever", 403))).toBe("access_denied");
    expect(gapReason(awsError("ThrottlingException"))).toBe("throttled");
    expect(gapReason(awsError("TooManyRequestsException", 429))).toBe("throttled");
    expect(gapReason(awsError("OptInRequired"))).toBe("not_available");
    expect(gapReason(awsError("InternalFailure", 500))).toBe("error");
    expect(gapReason("nope")).toBe("error");
  });

  test("mapLimit never runs more than the limit at once and counts failures", async () => {
    let active = 0;
    let peak = 0;
    const { results, failed } = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      if (n === 4) throw new Error("boom");
      return n;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(failed).toBe(1);
    expect(results.sort()).toEqual([1, 2, 3, 5, 6, 7]);
  });
});
