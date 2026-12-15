import { CLOUDFRONT_TLS13_ONLY_POLICIES } from "@/lib/aws/tls-policies";
import type { AssessedFinding } from "@/lib/scan/state";
import type { ServiceId } from "@/lib/scan/services";

/*
 * The readiness headline, defined once (BUILD_SPEC section 8):
 *
 *   the percentage of in-transit endpoints that are post-quantum ready.
 *
 * An endpoint is a load balancer listener, a CloudFront distribution, an API Gateway
 * custom domain, a VPN tunnel or a Transfer Family server. It is ready when its
 * assessment is "hybrid_pq" or "pq" and none of these holds:
 *
 *   - it uses ML-KEM-512, which the ISM does not approve (ISM-1995);
 *   - it is a TLS endpoint that also accepts TLS 1.2 or earlier, where key exchange
 *     is classical (post-quantum groups exist for TLS 1.3 only). For CloudFront that
 *     means any security policy other than a TLS 1.3-only one;
 *   - it is a VPN tunnel whose ML-KEM round is missing from a phase or not marked
 *     required, so the tunnel can come up on Diffie-Hellman alone.
 *
 * A ready TLS 1.3 endpoint still accepts classical groups from clients without
 * ML-KEM. What clients actually negotiated is shown separately, from CloudTrail.
 * The figure covers key exchange only. Signatures and certificates have their own
 * figure, signatureReadiness, at the end of this file.
 */
export const ENDPOINT_SERVICES: ServiceId[] = [
  "elbv2",
  "elb-classic",
  "cloudfront",
  "apigateway",
  "vpn",
  "transfer",
];

/** Stated wherever the figure is shown or exported. */
export const READINESS_DEFINITION =
  "Percentage of in-transit endpoints that offer post-quantum key exchange and accept nothing older than TLS 1.3. A VPN tunnel counts only when an ML-KEM round is required on both phases. ML-KEM-512 does not count.";

/** Why an endpoint is not counted as ready, most basic first. */
export const NOT_READY_REASONS = {
  no_post_quantum: "offer no post-quantum key exchange",
  ml_kem_512: "use ML-KEM-512, which the ISM does not approve",
  older_tls: "offer post-quantum key exchange but also accept TLS 1.2 or earlier",
  vpn_not_required: "permit an ML-KEM round that is not required on both phases",
} as const;
export type NotReadyReason = keyof typeof NOT_READY_REASONS;

export interface Readiness {
  /** Whole-number percentage, or null when the scan found no endpoints. */
  percent: number | null;
  ready: number;
  total: number;
  byService: { service: ServiceId; ready: number; total: number }[];
  /** Endpoints not counted, by reason. Reasons with no endpoints are left out. */
  notReady: { reason: NotReadyReason; count: number }[];
}

/** Services whose endpoints speak TLS and report the lowest version they accept. */
const TLS_SERVICES = ["elbv2", "elb-classic", "cloudfront", "apigateway"];

export function isEndpoint({ finding }: AssessedFinding): boolean {
  return (
    finding.assetType === "protocol" &&
    finding.purpose === "key_exchange" &&
    ENDPOINT_SERVICES.includes(finding.service as ServiceId)
  );
}

export const offersPostQuantum = ({ assessment }: AssessedFinding) =>
  assessment.quantumStatus === "hybrid_pq" || assessment.quantumStatus === "pq";

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Null when the endpoint is ready, otherwise the first reason it is not. */
export function notReadyReason(assessed: AssessedFinding): NotReadyReason | null {
  const { finding } = assessed;
  if (!offersPostQuantum(assessed)) return "no_post_quantum";

  if (finding.service === "vpn") {
    if (list(finding.details.additionalKeyExchanges).some((m) => Number(m) === 35)) {
      return "ml_kem_512";
    }
    const required =
      finding.details.phase1MlKemRequired === true && finding.details.phase2MlKemRequired === true;
    return required ? null : "vpn_not_required";
  }

  if (TLS_SERVICES.includes(finding.service)) {
    // An unknown lowest version is not taken on trust.
    if (finding.protocolVersion !== "TLSv1.3") return "older_tls";
    if (
      finding.service === "cloudfront" &&
      !CLOUDFRONT_TLS13_ONLY_POLICIES.includes(finding.parameter ?? "")
    ) {
      return "older_tls";
    }
  }
  return null;
}

export const isReady = (assessed: AssessedFinding) => notReadyReason(assessed) === null;

export function readiness(findings: AssessedFinding[]): Readiness {
  const endpoints = findings.filter(isEndpoint);
  const byService = ENDPOINT_SERVICES.map((service) => {
    const own = endpoints.filter((f) => f.finding.service === service);
    return { service, ready: own.filter(isReady).length, total: own.length };
  }).filter((row) => row.total > 0);

  const reasons = endpoints.map(notReadyReason);
  const ready = reasons.filter((reason) => reason === null).length;
  const notReady = (Object.keys(NOT_READY_REASONS) as NotReadyReason[])
    .map((reason) => ({ reason, count: reasons.filter((r) => r === reason).length }))
    .filter((row) => row.count > 0);

  return {
    // Rounded down, so the dial only reads 100 when every endpoint is ready.
    percent: endpoints.length === 0 ? null : Math.floor((ready / endpoints.length) * 100),
    ready,
    total: endpoints.length,
    byService,
    notReady,
  };
}

/*
 * The second figure: signatures and certificates.
 *
 *   the percentage of customer-managed signing keys, certificates and certificate
 *   authorities that use ML-DSA-65 or ML-DSA-87.
 *
 * ML-DSA-44 does not count (ISM-1991). AWS-managed certificates are left out of the
 * percentage, because the customer cannot change their algorithm; they are counted
 * separately so the reader can see how many there are.
 */
export const SIGNATURE_READINESS_DEFINITION =
  "Percentage of customer-managed signing keys, certificates and certificate authorities that use ML-DSA-65 or ML-DSA-87. AWS-managed certificates are not counted.";

export interface SignatureReadiness {
  /** Whole-number percentage, rounded down, or null when there is nothing to count. */
  percent: number | null;
  ready: number;
  total: number;
  /** AWS-managed signature assets, outside the percentage. */
  awsManaged: number;
}

const APPROVED_ML_DSA = ["65", "87"];

export const isSignatureAsset = ({ finding }: AssessedFinding) =>
  finding.purpose === "signature" &&
  (finding.assetType === "key" || finding.assetType === "certificate");

export const isSignatureReady = ({ finding }: AssessedFinding) =>
  finding.algorithm === "ML-DSA" && APPROVED_ML_DSA.includes(finding.parameter ?? "");

export function signatureReadiness(findings: AssessedFinding[]): SignatureReadiness {
  const assets = findings.filter(isSignatureAsset);
  const own = assets.filter((f) => f.finding.managedBy === "customer");
  const ready = own.filter(isSignatureReady).length;
  return {
    percent: own.length === 0 ? null : Math.floor((ready / own.length) * 100),
    ready,
    total: own.length,
    awsManaged: assets.length - own.length,
  };
}

/** One sentence for the figure, or null when the scan found nothing to count. */
export function signatureReadinessSentence(figure: SignatureReadiness): string | null {
  if (figure.percent === null) return null;
  const noun =
    figure.total === 1
      ? "customer-managed signing key or certificate uses"
      : "customer-managed signing keys and certificates use";
  return `${figure.ready} of ${figure.total} ${noun} ML-DSA-65 or ML-DSA-87 (${figure.percent}%).`;
}
