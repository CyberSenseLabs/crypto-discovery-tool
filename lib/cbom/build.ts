import type { Finding } from "@/lib/models";
import {
  READINESS_DEFINITION,
  SIGNATURE_READINESS_DEFINITION,
  readiness,
  signatureReadiness,
} from "@/lib/readiness";
import { GLOBAL_REGION } from "@/lib/scan/services";
import {
  scanGaps,
  skippedResources,
  type AssessedFinding,
  type ScanState,
} from "@/lib/scan/state";
import { TOOL_NAME, TOOL_VERSION } from "@/lib/version";

/*
 * Builds a CycloneDX 1.6 cryptographic bill of materials (BUILD_SPEC section 10).
 *
 * Asset mapping:
 *   - each distinct algorithm (family, parameter set and primitive) is one
 *     "algorithm" component; resources that simply use it, such as an encrypted
 *     bucket, are listed as its occurrences;
 *   - each KMS key is a "related-crypto-material" component pointing at its algorithm;
 *   - each certificate or certificate authority is a "certificate" component;
 *   - each TLS, SSH or IKE endpoint is a "protocol" component.
 *
 * The assessment travels with every asset as properties in the "lattice:" namespace.
 * The Excel workbook is built from this object and nothing else.
 */

export const NS = "lattice";

export interface CbomProperty {
  name: string;
  value: string;
}

export interface CbomComponent {
  type: "cryptographic-asset";
  "bom-ref": string;
  name: string;
  description?: string;
  cryptoProperties: {
    assetType: "algorithm" | "certificate" | "protocol" | "related-crypto-material";
    algorithmProperties?: Record<string, unknown>;
    certificateProperties?: Record<string, unknown>;
    relatedCryptoMaterialProperties?: Record<string, unknown>;
    protocolProperties?: Record<string, unknown>;
  };
  evidence?: { occurrences: { location: string; additionalContext?: string }[] };
  properties: CbomProperty[];
}

export interface Cbom {
  $schema: string;
  bomFormat: "CycloneDX";
  specVersion: "1.6";
  serialNumber: string;
  version: 1;
  metadata: {
    timestamp: string;
    tools: { components: { type: "application"; name: string; version: string }[] };
    component: { type: "platform"; "bom-ref": string; name: string };
    properties: CbomProperty[];
  };
  components: CbomComponent[];
  properties: CbomProperty[];
}

export interface CbomOptions {
  /** A random UUID, for example from crypto.randomUUID(). */
  uuid: string;
  /** When the BOM was produced. */
  timestamp: Date;
}

const prop = (name: string, value: unknown): CbomProperty => ({
  name: `${NS}:${name}`,
  value: String(value ?? ""),
});

const slug = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Properties shared by every asset that comes from one finding. */
function findingProperties({ finding, assessment }: AssessedFinding): CbomProperty[] {
  return [
    prop("findingId", finding.findingId),
    prop("service", finding.service),
    prop("region", finding.region),
    prop("resourceArn", finding.resourceArn),
    prop("resourceName", finding.resourceName),
    prop("purpose", finding.purpose),
    prop("exposure", finding.exposure),
    prop("managedBy", finding.managedBy),
    prop("evidence", finding.evidence),
    prop("observedAt", finding.observedAt),
    prop("quantumStatus", assessment.quantumStatus),
    prop("classicalStatus", assessment.classicalStatus),
    prop("policyStatus", assessment.policyStatus),
    prop("priority", assessment.priority),
    prop("ruleId", assessment.ruleId),
    prop("rationale", assessment.rationale),
    prop("recommendedAction", assessment.recommendedAction),
  ];
}

type Primitive = "signature" | "pke" | "key-agree" | "kem" | "block-cipher" | "mac" | "hash" | "unknown";

export function algorithmPrimitive(finding: Finding): Primitive {
  switch (finding.algorithm) {
    case "RSA":
      return finding.details.keyUsage === "ENCRYPT_DECRYPT" ? "pke" : "signature";
    case "ECDSA":
    case "EdDSA":
    case "ML-DSA":
    case "SM2":
      return "signature";
    case "ECDH":
    case "DH":
      return "key-agree";
    case "ML-KEM":
      return "kem";
    case "AES":
      return "block-cipher";
    case "HMAC":
      return "mac";
    case "SHA":
      return "hash";
    default:
      return "unknown";
  }
}

const FUNCTIONS: Record<Primitive, string[]> = {
  signature: ["sign", "verify"],
  pke: ["encrypt", "decrypt"],
  "key-agree": ["keyderive"],
  kem: ["encapsulate", "decapsulate"],
  "block-cipher": ["encrypt", "decrypt"],
  mac: ["tag"],
  hash: ["digest"],
  unknown: ["unknown"],
};

/** NIST post-quantum security category (0 means none is met). */
export function nistQuantumLevel(algorithm: string, parameter: string | null): number | undefined {
  const levels: Record<string, Record<string, number>> = {
    "ML-KEM": { "512": 1, "768": 3, "1024": 5 },
    "ML-DSA": { "44": 2, "65": 3, "87": 5 },
    AES: { "128": 1, "192": 3, "256": 5 },
  };
  if (levels[algorithm]) return levels[algorithm][parameter ?? ""];
  if (["RSA", "ECDSA", "ECDH", "EdDSA", "DH", "SM2"].includes(algorithm)) return 0;
  return undefined;
}

export function classicalSecurityBits(algorithm: string, parameter: string | null): number | undefined {
  const bits: Record<string, Record<string, number>> = {
    RSA: { "1024": 80, "2048": 112, "3072": 128 },
    ECDSA: { "P-256": 128, "P-384": 192, "P-521": 256, secp256k1: 128 },
    ECDH: { "P-256": 128, "P-384": 192, "P-521": 256 },
    EdDSA: { Ed25519: 128 },
    AES: { "128": 128, "192": 192, "256": 256 },
  };
  return bits[algorithm]?.[parameter ?? ""];
}

export function algorithmName(finding: Finding): string {
  if (finding.algorithm === "none") return "None (not encrypted)";
  return [finding.algorithm ?? "Unknown", finding.parameter].filter(Boolean).join("-");
}

const KEY_STATE: Record<string, string> = {
  Enabled: "active",
  Disabled: "suspended",
  PendingDeletion: "deactivated",
  PendingReplicaDeletion: "deactivated",
  Creating: "pre-activation",
  PendingImport: "pre-activation",
};

const PROTOCOL_TYPE: Record<string, string> = { TLS: "tls", SSH: "ssh", IKE: "ike" };

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String).filter(Boolean) : [];

const stamp = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, "Z");

export function buildCbom(scan: ScanState, options: CbomOptions): Cbom {
  const algorithms = new Map<string, { component: CbomComponent; uses: number; statuses: Set<string> }>();

  /** Returns the bom-ref of the algorithm component for a finding, creating it if needed. */
  function algorithmRef(item: AssessedFinding): string {
    const { finding, assessment } = item;
    const primitive = algorithmPrimitive(finding);
    const name = algorithmName(finding);
    const ref = `crypto/algorithm/${slug(name)}/${primitive}`;

    let entry = algorithms.get(ref);
    if (!entry) {
      const family = finding.algorithm ?? "";
      const curve = /^(P-\d+|secp|Ed)/.test(finding.parameter ?? "") ? finding.parameter : null;
      const quantum = nistQuantumLevel(family, finding.parameter);
      const classical = classicalSecurityBits(family, finding.parameter);
      entry = {
        uses: 0,
        statuses: new Set(),
        component: {
          type: "cryptographic-asset",
          "bom-ref": ref,
          name,
          cryptoProperties: {
            assetType: "algorithm",
            algorithmProperties: {
              primitive,
              ...(finding.parameter && !curve ? { parameterSetIdentifier: finding.parameter } : {}),
              ...(curve ? { curve } : {}),
              cryptoFunctions: FUNCTIONS[primitive],
              ...(classical !== undefined ? { classicalSecurityLevel: classical } : {}),
              ...(quantum !== undefined ? { nistQuantumSecurityLevel: quantum } : {}),
            },
          },
          properties: [],
        },
      };
      algorithms.set(ref, entry);
    }
    entry.uses += 1;
    entry.statuses.add(assessment.quantumStatus);
    return ref;
  }

  const assets: CbomComponent[] = [];

  for (const item of scan.findings) {
    const { finding, assessment } = item;
    const ref = `crypto/${finding.assetType}/${finding.findingId}`;
    const description = `${finding.service} ${finding.assetType} in ${
      finding.region === GLOBAL_REGION ? "all regions" : finding.region
    }`;

    if (finding.assetType === "algorithm") {
      // A resource that uses an algorithm: recorded as an occurrence of it.
      const entry = algorithms.get(algorithmRef(item))!;
      entry.component.evidence ??= { occurrences: [] };
      entry.component.evidence.occurrences.push({
        location: finding.resourceArn,
        additionalContext: JSON.stringify({
          findingId: finding.findingId,
          service: finding.service,
          region: finding.region,
          resourceName: finding.resourceName,
          purpose: finding.purpose,
          quantumStatus: assessment.quantumStatus,
          classicalStatus: assessment.classicalStatus,
          priority: assessment.priority,
          ruleId: assessment.ruleId,
          recommendedAction: assessment.recommendedAction,
        }),
      });
      continue;
    }

    if (finding.assetType === "key") {
      const size = Number(finding.parameter);
      const symmetric = ["AES", "HMAC"].includes(finding.algorithm ?? "");
      const state = KEY_STATE[String(finding.details.state ?? "")];
      assets.push({
        type: "cryptographic-asset",
        "bom-ref": ref,
        name: finding.resourceName,
        description,
        cryptoProperties: {
          assetType: "related-crypto-material",
          relatedCryptoMaterialProperties: {
            // KMS never exposes key material; this records that the key exists.
            type: symmetric ? "secret-key" : "private-key",
            id: finding.resourceArn,
            ...(state ? { state } : {}),
            algorithmRef: algorithmRef(item),
            ...(Number.isInteger(size) && size > 0 ? { size } : {}),
          },
        },
        properties: [
          ...findingProperties(item),
          prop("keySpec", finding.details.keySpec),
          prop("keyUsage", finding.details.keyUsage),
          prop("origin", finding.details.origin),
        ],
      });
      continue;
    }

    if (finding.assetType === "certificate") {
      const notAfter = finding.details.notAfter;
      assets.push({
        type: "cryptographic-asset",
        "bom-ref": ref,
        name: finding.resourceName,
        description,
        cryptoProperties: {
          assetType: "certificate",
          certificateProperties: {
            subjectName: finding.resourceName,
            ...(typeof notAfter === "string" ? { notValidAfter: notAfter } : {}),
            certificateFormat: "X.509",
          },
        },
        properties: [
          ...findingProperties(item),
          prop("keyAlgorithm", algorithmName(finding)),
          prop("keyAlgorithmRef", finding.algorithm ? algorithmRef(item) : ""),
          prop(
            "signatureAlgorithm",
            finding.details.signatureAlgorithm ?? finding.details.signingAlgorithm,
          ),
          prop("status", finding.details.status),
        ],
      });
      continue;
    }

    // Protocol endpoints.
    const ciphers = [
      ...strings(finding.details.ciphers),
      ...strings(finding.details.tlsCiphers),
      ...strings(finding.details.sshCiphers),
    ];
    const offered = [
      ...strings(finding.details.sshKexs),
      ...strings(finding.details.phase1DhGroups).map((g) => `DH group ${g}`),
      ...strings(finding.details.additionalKeyExchanges).map((m) => `additional method ${m}`),
    ];
    assets.push({
      type: "cryptographic-asset",
      "bom-ref": ref,
      name: finding.resourceName,
      description,
      cryptoProperties: {
        assetType: "protocol",
        protocolProperties: {
          type: PROTOCOL_TYPE[finding.protocol ?? ""] ?? "unknown",
          ...(finding.protocolVersion ? { version: finding.protocolVersion } : {}),
          ...(ciphers.length > 0 ? { cipherSuites: ciphers.map((name) => ({ name })) } : {}),
        },
      },
      properties: [
        ...findingProperties(item),
        prop("securityPolicy", finding.algorithm ? "" : finding.parameter),
        prop("protocols", strings(finding.details.protocols).join(", ")),
        prop("keyExchangeOffered", offered.join(", ")),
      ],
    });
  }

  for (const entry of algorithms.values()) {
    entry.component.properties = [
      prop("uses", entry.uses),
      prop("quantumStatus", [...entry.statuses].sort().join(", ")),
    ];
  }

  const ready = readiness(scan.findings);
  const signatures = signatureReadiness(scan.findings);
  const regions = scan.regions.filter((r) => r !== GLOBAL_REGION);
  const gaps = scanGaps(scan);

  return {
    $schema: "http://cyclonedx.org/schema/bom-1.6.schema.json",
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    serialNumber: `urn:uuid:${options.uuid}`,
    version: 1,
    metadata: {
      timestamp: stamp(options.timestamp),
      tools: { components: [{ type: "application", name: TOOL_NAME, version: TOOL_VERSION }] },
      component: {
        type: "platform",
        "bom-ref": `aws-account/${scan.accountId}`,
        name: `AWS account ${scan.accountId}`,
      },
      properties: [
        prop("accountId", scan.accountId),
        prop("scanStartedAt", scan.startedAt),
        prop("scanOutcome", scan.phase === "stopped" ? "stopped early" : "complete"),
        prop("dataSource", scan.mode === "mock" ? "demonstration data" : "live scan"),
        prop("regions", regions.join(", ")),
        prop("rulesVersion", scan.rules?.version),
        prop("ismVersion", scan.rules?.ismVersion ?? "not verified"),
        prop("ismCheckedOn", scan.rules?.ismCheckedOn ?? "not verified"),
        prop("readiness:percent", ready.percent ?? "n/a"),
        prop("readiness:endpointsReady", ready.ready),
        prop("readiness:endpointsTotal", ready.total),
        prop("readiness:noReadyOption", ready.noReadyOption.total),
        prop("readiness:noReadyOptionOfferingPostQuantum", ready.noReadyOption.offerPostQuantum),
        prop("readiness:noReadyOptionServices", ready.noReadyOption.services.join(", ")),
        prop("readiness:definition", READINESS_DEFINITION),
        prop("signatureReadiness:percent", signatures.percent ?? "n/a"),
        prop("signatureReadiness:ready", signatures.ready),
        prop("signatureReadiness:total", signatures.total),
        prop("signatureReadiness:awsManagedNotCounted", signatures.awsManaged),
        prop("signatureReadiness:definition", SIGNATURE_READINESS_DEFINITION),
      ],
    },
    components: [...[...algorithms.values()].map((e) => e.component), ...assets],
    // Coverage: what the scan could not read, so absence is not mistaken for a clean result.
    properties: [
      ...gaps.map((gap) => prop("coverage:gap", `${gap.region}|${gap.service}|${gap.reason}`)),
      prop("coverage:resourcesNotRead", skippedResources(scan)),
      prop("coverage:cloudTrailEventsRead", scan.cloudTrail.eventsRead),
      prop("coverage:cloudTrailTruncatedRegions", scan.cloudTrail.truncatedRegions.join(", ")),
    ],
  };
}

/** `<account>_cbom_<YYYYMMDD>_v<version>` plus an extension, as section 10 specifies. */
export function exportFileName(accountId: string | null, date: Date, extension: string): string {
  const day = date.toISOString().slice(0, 10).replaceAll("-", "");
  return `${accountId ?? "account"}_cbom_${day}_v${TOOL_VERSION}.${extension}`;
}
