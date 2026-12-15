/*
 * Post-quantum key exchange groups per load balancer security policy.
 *
 * DescribeSSLPolicies returns a policy's protocols and ciphers but not its key
 * exchange groups, so they are recorded here by hand from the AWS documentation
 * ("Security policies for your Application Load Balancer" and the Network Load
 * Balancer page of the same name). Re-check this table whenever AWS adds a policy,
 * and update the date. A policy with PQ in its name that is missing from the table
 * is reported as needing a check by hand rather than guessed at.
 */
export const TLS_POLICY_GROUPS_CHECKED_ON = "2026-12-15";

export interface PostQuantumGroups {
  /** "hybrid" pairs a classical curve with ML-KEM; "pure" is ML-KEM on its own. */
  kind: "hybrid" | "pure";
  /** The post-quantum groups the policy offers on TLS 1.3. */
  groups: string[];
  /** Classical groups a client without ML-KEM falls back to, where AWS documents them. */
  fallback?: string[];
}

const HYBRID: PostQuantumGroups = {
  kind: "hybrid",
  groups: ["X25519MLKEM768", "SecP256r1MLKEM768", "SecP384r1MLKEM1024"],
};
// CNSA 2.0 interop policies: ML-KEM-1024 alone, with the RFC 9151 (CNSA 1.0) curve
// kept as a fallback during the transition.
const CNSA2: PostQuantumGroups = { kind: "pure", groups: ["MLKEM1024"], fallback: ["secp384r1"] };

const ELB_POLICIES: Record<string, PostQuantumGroups> = {
  "ELBSecurityPolicy-TLS13-1-3-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Ext2-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Ext1-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-0-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-3-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Res-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Ext2-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Ext1-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-2-Ext0-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-0-FIPS-PQ-2025-09": HYBRID,
  "ELBSecurityPolicy-TLS13-1-3-CNSA2-INTEROP1-FIPS-PQ-2026-07": CNSA2,
  "ELBSecurityPolicy-TLS13-1-2-CNSA2-INTEROP2-FIPS-PQ-2026-07": CNSA2,
};

/** The post-quantum groups a load balancer policy offers, or null if it is not in the table. */
export function elbPostQuantumGroups(policy: string | null | undefined): PostQuantumGroups | null {
  return (policy && ELB_POLICIES[policy]) || null;
}

export const ELB_POLICIES_WITH_POST_QUANTUM = Object.keys(ELB_POLICIES);

/*
 * CloudFront security policies under which every viewer connection can use
 * post-quantum key exchange. AWS documents the hybrid groups (X25519MLKEM768,
 * SecP256r1MLKEM768) for TLS 1.3 only and does not tie them to a security policy, so
 * the test here is that the policy accepts TLS 1.3 and nothing older. Checked against
 * "Supported protocols and ciphers between viewers and CloudFront" on the date above.
 */
export const CLOUDFRONT_TLS13_ONLY_POLICIES = ["TLSv1.3_2025"];

/*
 * Services whose endpoints have no ready setting to choose, so the readiness figure
 * counts them separately. Checked on the date above against "Supported security
 * policies" in the API Gateway developer guide: every policy with PQ in its name also
 * accepts TLS 1.2, and no policy that accepts only TLS 1.3 offers post-quantum key
 * exchange. Remove a service as soon as AWS offers it a ready setting.
 *
 * Classic Load Balancers are left out on purpose. They have no ready setting either,
 * but their owner can replace them with a load balancer that does, so they stay in
 * the percentage.
 */
export const SERVICES_WITHOUT_READY_OPTION: readonly string[] = ["apigateway"];
