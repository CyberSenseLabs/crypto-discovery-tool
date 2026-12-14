import type { AssessedFinding } from "@/lib/scan/state";
import type { ServiceId } from "@/lib/scan/services";

/*
 * The readiness headline, defined once (BUILD_SPEC section 8):
 *
 *   the percentage of in-transit endpoints that offer post-quantum key exchange.
 *
 * An endpoint is a load balancer listener, a CloudFront distribution, an API Gateway
 * custom domain, a VPN tunnel or a Transfer Family server. It counts as offering
 * post-quantum key exchange when its assessment is "hybrid_pq" or "pq".
 *
 * "Offers" is deliberate: a hybrid endpoint still accepts classical key exchange
 * from clients that do not support ML-KEM. What clients actually negotiated is
 * shown separately, from CloudTrail.
 */
export const ENDPOINT_SERVICES: ServiceId[] = [
  "elbv2",
  "elb-classic",
  "cloudfront",
  "apigateway",
  "vpn",
  "transfer",
];

export interface Readiness {
  /** Whole-number percentage, or null when the scan found no endpoints. */
  percent: number | null;
  ready: number;
  total: number;
  byService: { service: ServiceId; ready: number; total: number }[];
}

export function isEndpoint({ finding }: AssessedFinding): boolean {
  return (
    finding.assetType === "protocol" &&
    finding.purpose === "key_exchange" &&
    ENDPOINT_SERVICES.includes(finding.service as ServiceId)
  );
}

export const offersPostQuantum = ({ assessment }: AssessedFinding) =>
  assessment.quantumStatus === "hybrid_pq" || assessment.quantumStatus === "pq";

export function readiness(findings: AssessedFinding[]): Readiness {
  const endpoints = findings.filter(isEndpoint);
  const byService = ENDPOINT_SERVICES.map((service) => {
    const own = endpoints.filter((f) => f.finding.service === service);
    return { service, ready: own.filter(offersPostQuantum).length, total: own.length };
  }).filter((row) => row.total > 0);

  const ready = endpoints.filter(offersPostQuantum).length;
  return {
    // Rounded down, so the dial only reads 100 when every endpoint is ready.
    percent: endpoints.length === 0 ? null : Math.floor((ready / endpoints.length) * 100),
    ready,
    total: endpoints.length,
    byService,
  };
}
