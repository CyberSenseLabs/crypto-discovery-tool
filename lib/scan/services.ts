/** The services a scan covers (BUILD_SPEC 7.3), in the order shown on screen. */
export const SCAN_SERVICES = [
  { id: "kms", short: "KMS", label: "KMS", scope: "regional" },
  { id: "acm", short: "ACM", label: "Certificate Manager", scope: "regional" },
  { id: "acm-pca", short: "PCA", label: "Private CA", scope: "regional" },
  { id: "elbv2", short: "ELB", label: "Load balancers", scope: "regional" },
  { id: "elb-classic", short: "CLB", label: "Classic load balancers", scope: "regional" },
  { id: "apigateway", short: "API GW", label: "API Gateway", scope: "regional" },
  { id: "vpn", short: "VPN", label: "Site-to-Site VPN", scope: "regional" },
  { id: "rds", short: "RDS", label: "RDS and Aurora", scope: "regional" },
  { id: "transfer", short: "SFTP", label: "Transfer Family", scope: "regional" },
  { id: "cloudtrail", short: "Trail", label: "CloudTrail", scope: "regional" },
  { id: "cloudfront", short: "CloudFront", label: "CloudFront", scope: "global" },
  { id: "s3", short: "S3", label: "S3", scope: "global" },
] as const;

export type ServiceId = (typeof SCAN_SERVICES)[number]["id"];
export type ServiceScope = (typeof SCAN_SERVICES)[number]["scope"];

/** Pseudo-region for services that are scanned once per account. */
export const GLOBAL_REGION = "global";

export function servicesFor(region: string) {
  const scope: ServiceScope = region === GLOBAL_REGION ? "global" : "regional";
  return SCAN_SERVICES.filter((s) => s.scope === scope);
}
