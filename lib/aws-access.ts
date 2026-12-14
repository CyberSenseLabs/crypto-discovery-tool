import policy from "@/policies/aws-readonly-policy.json";

const SERVICE_NAMES: Record<string, string> = {
  sts: "STS",
  ec2: "EC2 and Site-to-Site VPN",
  kms: "KMS",
  acm: "Certificate Manager",
  "acm-pca": "Private CA",
  elasticloadbalancing: "Load balancers",
  cloudfront: "CloudFront",
  apigateway: "API Gateway",
  rds: "RDS and Aurora",
  s3: "S3",
  transfer: "Transfer Family",
  cloudtrail: "CloudTrail",
};

export interface ServiceAccess {
  service: string;
  actions: string[];
}

/**
 * The read-only actions the tool asks for, grouped by service. Read straight from
 * the policy file users install, so the landing page cannot drift from it.
 */
export function readOnlyAccess(): ServiceAccess[] {
  const groups = new Map<string, string[]>();
  for (const statement of policy.Statement) {
    for (const action of statement.Action) {
      const [prefix, name] = action.split(":");
      const service = SERVICE_NAMES[prefix] ?? prefix;
      groups.set(service, [...(groups.get(service) ?? []), name]);
    }
  }
  return [...groups].map(([service, actions]) => ({ service, actions }));
}

export function readOnlyActionCount(): number {
  return policy.Statement.reduce((n, s) => n + s.Action.length, 0);
}
