import type { FixtureResponder } from "@/lib/aws/clients";
import { MOCK_ACCOUNT_ID } from "@/lib/aws/config";

/*
 * Example AWS responses for demonstration mode and tests. Everything here is
 * invented and uses the fake account 123456789012; nothing came from a real account.
 */

const A = MOCK_ACCOUNT_ID;
export const FIXTURE_REGIONS = ["ap-southeast-2", "us-east-1"];
const SYD = "ap-southeast-2";

class FixtureAccessDenied extends Error {
  name = "AccessDeniedException";
  $metadata = { httpStatusCode: 403 };
}

const event = (source: string, tls: object | null, agent: string, role: string) => ({
  EventSource: source,
  CloudTrailEvent: JSON.stringify({
    eventSource: source,
    userAgent: agent,
    userIdentity: {
      type: "AssumedRole",
      arn: `arn:aws:sts::${A}:assumed-role/${role}/session`,
      sessionContext: { sessionIssuer: { arn: `arn:aws:iam::${A}:role/${role}` } },
    },
    ...(tls ? { tlsDetails: tls } : {}),
  }),
});
const repeat = <T,>(n: number, item: T) => Array.from({ length: n }, () => item);

const KMS_KEYS: Record<string, { id: string; spec: string; usage: string; manager: string; alias: string }[]> = {
  [SYD]: [
    { id: "11111111-aaaa-4aaa-8aaa-000000000001", spec: "SYMMETRIC_DEFAULT", usage: "ENCRYPT_DECRYPT", manager: "CUSTOMER", alias: "alias/app-data" },
    { id: "11111111-aaaa-4aaa-8aaa-000000000002", spec: "RSA_2048", usage: "SIGN_VERIFY", manager: "CUSTOMER", alias: "alias/token-signing" },
    { id: "11111111-aaaa-4aaa-8aaa-000000000003", spec: "ECC_NIST_P256", usage: "KEY_AGREEMENT", manager: "CUSTOMER", alias: "alias/partner-agreement" },
    { id: "11111111-aaaa-4aaa-8aaa-000000000004", spec: "ML_DSA_65", usage: "SIGN_VERIFY", manager: "CUSTOMER", alias: "alias/release-signing-pq" },
    { id: "11111111-aaaa-4aaa-8aaa-000000000005", spec: "SYMMETRIC_DEFAULT", usage: "ENCRYPT_DECRYPT", manager: "AWS", alias: "alias/aws/rds" },
  ],
  "us-east-1": [
    { id: "22222222-bbbb-4bbb-8bbb-000000000001", spec: "SYMMETRIC_DEFAULT", usage: "ENCRYPT_DECRYPT", manager: "CUSTOMER", alias: "alias/logs" },
    { id: "22222222-bbbb-4bbb-8bbb-000000000002", spec: "HMAC_256", usage: "GENERATE_VERIFY_MAC", manager: "CUSTOMER", alias: "alias/webhook-mac" },
  ],
};

const elbArn = (region: string, kind: string, name: string) =>
  `arn:aws:elasticloadbalancing:${region}:${A}:loadbalancer/${kind}/${name}/50dc6c495c0c9188`;

const SSL_POLICIES: Record<string, { SslProtocols: string[]; Ciphers: { Name: string }[] }> = {
  "ELBSecurityPolicy-TLS13-1-2-PQ-2025-09": {
    SslProtocols: ["TLSv1.2", "TLSv1.3"],
    Ciphers: [{ Name: "TLS_AES_128_GCM_SHA256" }, { Name: "TLS_AES_256_GCM_SHA384" }, { Name: "ECDHE-RSA-AES256-GCM-SHA384" }],
  },
  "ELBSecurityPolicy-TLS13-1-2-2021-06": {
    SslProtocols: ["TLSv1.2", "TLSv1.3"],
    Ciphers: [{ Name: "TLS_AES_128_GCM_SHA256" }, { Name: "TLS_AES_256_GCM_SHA384" }, { Name: "ECDHE-RSA-AES128-GCM-SHA256" }],
  },
  "ELBSecurityPolicy-2016-08": {
    SslProtocols: ["TLSv1", "TLSv1.1", "TLSv1.2"],
    Ciphers: [{ Name: "ECDHE-RSA-AES128-GCM-SHA256" }, { Name: "AES128-SHA" }, { Name: "DES-CBC3-SHA" }],
  },
};

type Handler = (input: Record<string, unknown>, region: string) => object;

const HANDLERS: Record<string, Record<string, Handler>> = {
  STSClient: { GetCallerIdentity: () => ({ Account: A }) },

  EC2Client: {
    DescribeRegions: () => ({ Regions: FIXTURE_REGIONS.map((RegionName) => ({ RegionName })) }),
    DescribeVpnConnections: (_i, region) =>
      region !== SYD
        ? { VpnConnections: [] }
        : {
            VpnConnections: [
              {
                VpnConnectionId: "vpn-0a1b2c3d4e5f60001",
                State: "available",
                Options: {
                  OutsideIpAddressType: "PublicIpv4",
                  TunnelOptions: [1, 2].map(() => ({
                    // A real response carries a pre-shared key here; the collector must ignore it.
                    PreSharedKey: "fixture-psk-must-never-appear",
                    IkeVersions: [{ Value: "ikev2" }],
                    Phase1EncryptionAlgorithms: [{ Value: "AES256-GCM-16" }],
                    Phase2EncryptionAlgorithms: [{ Value: "AES256-GCM-16" }],
                    Phase1IntegrityAlgorithms: [{ Value: "SHA2-384" }],
                    Phase2IntegrityAlgorithms: [{ Value: "SHA2-384" }],
                    Phase1DHGroupNumbers: [{ Value: 20 }, { Value: 21 }],
                    Phase2DHGroupNumbers: [{ Value: 20 }],
                  })),
                },
              },
            ],
          },
  },

  KMSClient: {
    ListKeys: (_i, region) => ({
      Keys: (KMS_KEYS[region] ?? []).map((k) => ({ KeyId: k.id, KeyArn: `arn:aws:kms:${region}:${A}:key/${k.id}` })),
    }),
    ListAliases: (_i, region) => ({
      Aliases: (KMS_KEYS[region] ?? []).map((k) => ({ AliasName: k.alias, TargetKeyId: k.id })),
    }),
    DescribeKey: (input, region) => {
      const key = (KMS_KEYS[region] ?? []).find((k) => k.id === input.KeyId);
      if (!key) throw new FixtureAccessDenied();
      return {
        KeyMetadata: {
          KeyId: key.id,
          Arn: `arn:aws:kms:${region}:${A}:key/${key.id}`,
          KeySpec: key.spec,
          KeyUsage: key.usage,
          KeyManager: key.manager,
          Origin: "AWS_KMS",
          KeyState: "Enabled",
          MultiRegion: false,
        },
      };
    },
  },

  ACMClient: {
    ListCertificates: (_i, region) => ({
      CertificateSummaryList:
        region === SYD
          ? [1, 2].map((n) => ({ CertificateArn: `arn:aws:acm:${region}:${A}:certificate/cert-000${n}` }))
          : [{ CertificateArn: `arn:aws:acm:${region}:${A}:certificate/cert-0003` }],
    }),
    DescribeCertificate: (input) => {
      const arn = String(input.CertificateArn);
      const imported = arn.endsWith("0002");
      return {
        Certificate: {
          CertificateArn: arn,
          DomainName: arn.endsWith("0001") ? "app.example.com" : imported ? "legacy.example.com" : "cdn.example.com",
          KeyAlgorithm: imported ? "RSA_2048" : arn.endsWith("0003") ? "EC_prime256v1" : "RSA_2048",
          SignatureAlgorithm: arn.endsWith("0003") ? "SHA256WITHECDSA" : "SHA256WITHRSA",
          Status: "ISSUED",
          Type: imported ? "IMPORTED" : "AMAZON_ISSUED",
          NotAfter: new Date("2027-06-30T00:00:00Z"),
          InUseBy: imported ? [] : ["in-use"],
        },
      };
    },
  },

  ACMPCAClient: {
    ListCertificateAuthorities: (_i, region) => ({
      CertificateAuthorities:
        region !== SYD
          ? []
          : [
              {
                Arn: `arn:aws:acm-pca:${region}:${A}:certificate-authority/ca-0001`,
                Status: "ACTIVE",
                Type: "SUBORDINATE",
                NotAfter: new Date("2031-01-01T00:00:00Z"),
                CertificateAuthorityConfiguration: {
                  KeyAlgorithm: "RSA_4096",
                  SigningAlgorithm: "SHA512WITHRSA",
                  Subject: { CommonName: "Example Internal Issuing CA" },
                },
              },
            ],
    }),
  },

  ElasticLoadBalancingV2Client: {
    DescribeLoadBalancers: (_i, region) => ({
      LoadBalancers:
        region === SYD
          ? [
              { LoadBalancerArn: elbArn(region, "app", "public-web"), LoadBalancerName: "public-web", Scheme: "internet-facing", Type: "application" },
              { LoadBalancerArn: elbArn(region, "app", "internal-api"), LoadBalancerName: "internal-api", Scheme: "internal", Type: "application" },
            ]
          : [{ LoadBalancerArn: elbArn(region, "net", "edge-tls"), LoadBalancerName: "edge-tls", Scheme: "internet-facing", Type: "network" }],
    }),
    DescribeListeners: (input) => {
      const arn = String(input.LoadBalancerArn);
      const listener = (port: number, Protocol: string, SslPolicy?: string) => ({
        ListenerArn: arn.replace(":loadbalancer/", ":listener/") + `/${port}`,
        LoadBalancerArn: arn,
        Port: port,
        Protocol,
        SslPolicy,
      });
      if (arn.includes("public-web")) {
        return { Listeners: [listener(443, "HTTPS", "ELBSecurityPolicy-TLS13-1-2-PQ-2025-09"), listener(80, "HTTP")] };
      }
      if (arn.includes("internal-api")) {
        return { Listeners: [listener(443, "HTTPS", "ELBSecurityPolicy-TLS13-1-2-2021-06")] };
      }
      return { Listeners: [listener(443, "TLS", "ELBSecurityPolicy-2016-08")] };
    },
    DescribeSSLPolicies: (input) => ({
      SslPolicies: (input.Names as string[]).map((Name) => ({ Name, ...SSL_POLICIES[Name] })),
    }),
  },

  ElasticLoadBalancingClient: {
    DescribeLoadBalancers: (_i, region) => ({
      LoadBalancerDescriptions:
        region !== "us-east-1"
          ? []
          : [
              {
                LoadBalancerName: "legacy-classic",
                Scheme: "internet-facing",
                ListenerDescriptions: [
                  {
                    Listener: { Protocol: "HTTPS", LoadBalancerPort: 443, InstancePort: 80 },
                    PolicyNames: ["ELBSecurityPolicy-2016-08-negotiation"],
                  },
                ],
              },
            ],
    }),
    DescribeLoadBalancerPolicies: () => ({
      PolicyDescriptions: [
        {
          PolicyName: "ELBSecurityPolicy-2016-08-negotiation",
          PolicyTypeName: "SSLNegotiationPolicyType",
          PolicyAttributeDescriptions: [
            { AttributeName: "Reference-Security-Policy", AttributeValue: "ELBSecurityPolicy-2016-08" },
            { AttributeName: "Protocol-TLSv1", AttributeValue: "true" },
            { AttributeName: "Protocol-TLSv1.1", AttributeValue: "true" },
            { AttributeName: "Protocol-TLSv1.2", AttributeValue: "true" },
            { AttributeName: "ECDHE-RSA-AES128-GCM-SHA256", AttributeValue: "true" },
            { AttributeName: "DES-CBC3-SHA", AttributeValue: "true" },
            { AttributeName: "RC4-SHA", AttributeValue: "false" },
          ],
        },
      ],
    }),
  },

  CloudFrontClient: {
    ListDistributions: () => ({
      DistributionList: {
        Items: [
          {
            Id: "E1EXAMPLE00001",
            ARN: `arn:aws:cloudfront::${A}:distribution/E1EXAMPLE00001`,
            DomainName: "d111111abcdef8.cloudfront.net",
            Aliases: { Quantity: 1, Items: ["cdn.example.com"] },
            Enabled: true,
            HttpVersion: "http2and3",
            ViewerCertificate: { CertificateSource: "acm", MinimumProtocolVersion: "TLSv1.2_2021" },
          },
          {
            Id: "E1EXAMPLE00002",
            ARN: `arn:aws:cloudfront::${A}:distribution/E1EXAMPLE00002`,
            DomainName: "d222222abcdef8.cloudfront.net",
            Aliases: { Quantity: 0, Items: [] },
            Enabled: true,
            HttpVersion: "http2",
            ViewerCertificate: { CloudFrontDefaultCertificate: true, MinimumProtocolVersion: "TLSv1" },
          },
        ],
      },
    }),
  },

  APIGatewayClient: {
    GetDomainNames: (_i, region) => ({
      items:
        region !== SYD
          ? []
          : [
              {
                domainName: "api.example.com",
                domainNameArn: `arn:aws:apigateway:${region}::/domainnames/api.example.com`,
                securityPolicy: "SecurityPolicy_TLS13_1_2_PQ_2025_09",
                endpointConfiguration: { types: ["REGIONAL"] },
              },
              {
                domainName: "partners.example.com",
                domainNameArn: `arn:aws:apigateway:${region}::/domainnames/partners.example.com`,
                securityPolicy: "TLS_1_2",
                endpointConfiguration: { types: ["REGIONAL"] },
              },
            ],
    }),
  },

  ApiGatewayV2Client: {
    GetDomainNames: (_i, region) => ({
      Items:
        region !== SYD
          ? []
          : [
              // Also listed by the v1 API above; the collector reports it once.
              { DomainName: "api.example.com", DomainNameConfigurations: [{ SecurityPolicy: "TLS_1_2", EndpointType: "REGIONAL" }] },
              { DomainName: "events.example.com", DomainNameConfigurations: [{ SecurityPolicy: "TLS_1_2", EndpointType: "REGIONAL" }] },
            ],
    }),
  },

  RDSClient: {
    DescribeDBClusters: (_i, region) => ({
      DBClusters:
        region !== SYD
          ? []
          : [
              {
                DBClusterArn: `arn:aws:rds:${region}:${A}:cluster:orders`,
                DBClusterIdentifier: "orders",
                StorageEncrypted: true,
                KmsKeyId: `arn:aws:kms:${region}:${A}:key/11111111-aaaa-4aaa-8aaa-000000000005`,
                Engine: "aurora-postgresql",
              },
            ],
    }),
    DescribeDBInstances: (_i, region) => ({
      DBInstances:
        region !== SYD
          ? []
          : [
              {
                DBInstanceArn: `arn:aws:rds:${region}:${A}:db:orders-1`,
                DBInstanceIdentifier: "orders-1",
                DBClusterIdentifier: "orders",
                StorageEncrypted: true,
                Engine: "aurora-postgresql",
                CACertificateIdentifier: "rds-ca-rsa2048-g1",
                PubliclyAccessible: false,
              },
              {
                DBInstanceArn: `arn:aws:rds:${region}:${A}:db:reporting`,
                DBInstanceIdentifier: "reporting",
                StorageEncrypted: false,
                Engine: "mysql",
                CACertificateIdentifier: "rds-ca-ecc384-g1",
                PubliclyAccessible: false,
              },
            ],
    }),
  },

  S3Client: {
    ListBuckets: () => ({
      Buckets: [
        { Name: "example-app-uploads", BucketRegion: SYD },
        { Name: "example-audit-logs", BucketRegion: "us-east-1" },
        { Name: "example-restricted", BucketRegion: SYD },
      ],
    }),
    GetBucketEncryption: (input) => {
      if (input.Bucket === "example-restricted") throw new FixtureAccessDenied();
      const kms = input.Bucket === "example-app-uploads";
      return {
        ServerSideEncryptionConfiguration: {
          Rules: [
            {
              ApplyServerSideEncryptionByDefault: kms
                ? { SSEAlgorithm: "aws:kms", KMSMasterKeyID: `arn:aws:kms:${SYD}:${A}:key/11111111-aaaa-4aaa-8aaa-000000000001` }
                : { SSEAlgorithm: "AES256" },
              BucketKeyEnabled: kms,
            },
          ],
        },
      };
    },
  },

  TransferClient: {
    ListServers: (_i, region) => {
      // One service in one region is denied, to show a coverage gap in the demonstration.
      if (region === "us-east-1") throw new FixtureAccessDenied();
      return { Servers: [{ ServerId: "s-0123456789abcdef0", Arn: `arn:aws:transfer:${region}:${A}:server/s-0123456789abcdef0` }] };
    },
    DescribeServer: (input, region) => ({
      Server: {
        Arn: `arn:aws:transfer:${region}:${A}:server/${input.ServerId}`,
        ServerId: input.ServerId,
        Protocols: ["SFTP"],
        EndpointType: "PUBLIC",
        SecurityPolicyName: "TransferSecurityPolicy-2024-01",
      },
    }),
    DescribeSecurityPolicy: (input) => ({
      SecurityPolicy: {
        SecurityPolicyName: input.SecurityPolicyName,
        Fips: false,
        SshKexs: ["ecdh-sha2-nistp256", "ecdh-sha2-nistp384", "curve25519-sha256", "diffie-hellman-group16-sha512"],
        SshCiphers: ["aes256-gcm@openssh.com", "aes128-gcm@openssh.com", "aes256-ctr"],
        SshMacs: ["hmac-sha2-256-etm@openssh.com", "hmac-sha2-512-etm@openssh.com"],
        SshHostKeyAlgorithms: ["rsa-sha2-256", "rsa-sha2-512", "ecdsa-sha2-nistp256"],
        TlsCiphers: [],
      },
    }),
  },

  CloudTrailClient: {
    LookupEvents: (_i, region) => ({
      Events:
        region === SYD
          ? [
              ...repeat(14, event("kms.amazonaws.com", { tlsVersion: "TLSv1.3", cipherSuite: "TLS_AES_256_GCM_SHA384", keyExchange: "X25519MLKEM768" }, "aws-sdk-js/3.1189.0", "app-runtime")),
              ...repeat(9, event("s3.amazonaws.com", { tlsVersion: "TLSv1.3", cipherSuite: "TLS_AES_128_GCM_SHA256", keyExchange: "x25519" }, "Boto3/1.34.0 Python/3.12", "data-pipeline")),
              ...repeat(4, event("ec2.amazonaws.com", { tlsVersion: "TLSv1.2", cipherSuite: "ECDHE-RSA-AES128-GCM-SHA256" }, "aws-cli/2.15.0", "ops-admin")),
              ...repeat(3, event("rds.amazonaws.com", null, "rds.amazonaws.com", "service")),
            ]
          : [
              ...repeat(6, event("sts.amazonaws.com", { tlsVersion: "TLSv1.3", cipherSuite: "TLS_AES_128_GCM_SHA256", keyExchange: "secp256r1" }, "aws-sdk-java/2.25.0", "build-agent")),
            ],
    }),
  },
};

/** Answers SDK commands from the example data above. Unknown commands are denied. */
export const fixtureResponder: FixtureResponder = (clientName, operation, input, region) => {
  const handler = HANDLERS[clientName]?.[operation];
  if (!handler) throw new FixtureAccessDenied();
  return handler((input ?? {}) as Record<string, unknown>, region);
};
