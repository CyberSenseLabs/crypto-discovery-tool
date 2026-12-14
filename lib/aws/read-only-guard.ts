/**
 * Read-only guard (BUILD_SPEC sections 3 and 7.4).
 *
 * Every AWS SDK client is created through `createReadOnlyClient` in
 * client-factory.ts, which installs this middleware. A command is sent only if:
 *   1. its name starts with List, Describe, Get or Lookup, and
 *   2. it is on the explicit list of operations the tool uses (section 7.3).
 * The second check keeps out read operations that return secret material, such as
 * GetSecretValue or GetObject, which the prefix rule alone would let through.
 */

export const ALLOWED_PREFIXES = ["List", "Describe", "Get", "Lookup"] as const;

/** Operations from BUILD_SPEC section 7.3, by SDK client name. */
export const ALLOWED_OPERATIONS: Record<string, readonly string[]> = {
  STSClient: ["GetCallerIdentity"],
  EC2Client: ["DescribeRegions", "DescribeVpnConnections"],
  KMSClient: ["ListKeys", "DescribeKey", "ListAliases"],
  ACMClient: ["ListCertificates", "DescribeCertificate"],
  ACMPCAClient: ["ListCertificateAuthorities", "DescribeCertificateAuthority"],
  ElasticLoadBalancingV2Client: [
    "DescribeLoadBalancers",
    "DescribeListeners",
    "DescribeSSLPolicies",
  ],
  ElasticLoadBalancingClient: [
    "DescribeLoadBalancers",
    "DescribeLoadBalancerPolicies",
  ],
  CloudFrontClient: ["ListDistributions"],
  APIGatewayClient: ["GetDomainNames"],
  ApiGatewayV2Client: ["GetDomainNames"],
  RDSClient: ["DescribeDBInstances", "DescribeDBClusters"],
  S3Client: ["ListBuckets", "GetBucketEncryption"],
  TransferClient: ["ListServers", "DescribeServer", "DescribeSecurityPolicy"],
  CloudTrailClient: ["LookupEvents"],
};

export class ReadOnlyViolationError extends Error {
  constructor(clientName: string, commandName: string) {
    super(`Blocked by read-only guard: ${clientName} ${commandName}`);
    this.name = "ReadOnlyViolationError";
  }
}

export interface GuardOptions {
  /** Extra command names to allow. Used once, in session.ts, for AssumeRole. */
  allow?: readonly string[];
}

export function assertReadOnly(
  clientName: string,
  commandName: string,
  options: GuardOptions = {},
): void {
  if (options.allow?.includes(commandName)) return;

  const operation = commandName.replace(/Command$/, "");
  const hasPrefix = ALLOWED_PREFIXES.some((prefix) => operation.startsWith(prefix));
  const isListed = ALLOWED_OPERATIONS[clientName]?.includes(operation) ?? false;
  if (!hasPrefix || !isListed) {
    throw new ReadOnlyViolationError(clientName, commandName);
  }
}

interface GuardableClient {
  middlewareStack: {
    add(
      middleware: (
        next: (args: unknown) => Promise<unknown>,
        context: { clientName?: string; commandName?: string },
      ) => (args: unknown) => Promise<unknown>,
      options: { step: "initialize"; priority: "high"; name: string },
    ): void;
  };
}

/** Installs the guard at the very start of the client's middleware stack. */
export function installReadOnlyGuard<C>(client: C, options: GuardOptions = {}): C {
  (client as unknown as GuardableClient).middlewareStack.add(
    (next, context) => async (args) => {
      // Unknown names are rejected: the guard fails closed.
      assertReadOnly(context.clientName ?? "", context.commandName ?? "", options);
      return next(args);
    },
    { step: "initialize", priority: "high", name: "readOnlyGuard" },
  );
  return client;
}
