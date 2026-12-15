import { NS, type Cbom, type CbomComponent, type CbomProperty } from "@/lib/cbom/build";
import { STYLE, writeXlsx, type Cell, type SheetSpec, type StyleId } from "@/lib/export/xlsx-writer";
import { TOOL_NAME } from "@/lib/version";

/*
 * Builds the Excel workbook from the CBOM object and nothing else (BUILD_SPEC
 * section 10), so the two exports can never disagree.
 */

const STATUS_LABEL: Record<string, string> = {
  vulnerable: "Quantum-vulnerable",
  hybrid_pq: "Hybrid post-quantum",
  pq: "Post-quantum",
  symmetric_ok: "Symmetric, adequate",
  symmetric_weak: "Symmetric, below long-term bar",
  unknown: "Not classified",
};
const CLASSICAL_LABEL: Record<string, string> = {
  ok: "OK",
  weak: "Weak today",
  deprecated: "Broken or deprecated today",
};
const POLICY_LABEL: Record<string, string> = {
  not_approved: "Not ISM-approved today",
  approved_until_2030: "ISM-approved until 2030",
  meets_target: "Meets the ISM 2030 target",
  not_assessed: "Not assessed against the ISM",
};
const GAP_LABEL: Record<string, string> = {
  access_denied: "Access denied",
  throttled: "Rate limited by AWS",
  not_available: "Not available in this region",
  error: "Could not be read",
};

const reader = (properties: CbomProperty[] | undefined) => (name: string) =>
  properties?.find((p) => p.name === `${NS}:${name}`)?.value ?? "";

const status = (value: string) =>
  value
    .split(", ")
    .map((s) => STATUS_LABEL[s] ?? s)
    .join(", ");
const region = (value: string) => (value === "global" ? "All regions" : value);
const priority = (value: string | number): Cell => {
  const n = Number(value);
  return n >= 1 && n <= 4 ? n : null;
};

const PRIORITY_STYLE: Record<number, StyleId> = {
  1: STYLE.p1,
  2: STYLE.p2,
  3: STYLE.p3,
  4: STYLE.p4,
};
/** Colours the first column, which holds the priority on every asset sheet. */
const priorityFirst: SheetSpec["styleFor"] = (_row, column, value) =>
  column === 0 && typeof value === "number" ? PRIORITY_STYLE[value] : undefined;

const byPriority = (a: Cell[], b: Cell[]) =>
  (Number(a[0]) || 9) - (Number(b[0]) || 9) || String(a[1]).localeCompare(String(b[1]));

const of = (bom: Cbom, type: CbomComponent["cryptoProperties"]["assetType"]) =>
  bom.components.filter((c) => c.cryptoProperties.assetType === type);

function algorithmSheet(bom: Cbom): SheetSpec {
  const rows: Cell[][] = [];
  for (const component of of(bom, "algorithm")) {
    const get = reader(component.properties);
    const properties = component.cryptoProperties.algorithmProperties ?? {};
    const common = [
      component.name,
      String(properties.primitive ?? ""),
      String(properties.parameterSetIdentifier ?? properties.curve ?? ""),
      typeof properties.classicalSecurityLevel === "number" ? properties.classicalSecurityLevel : null,
      typeof properties.nistQuantumSecurityLevel === "number" ? properties.nistQuantumSecurityLevel : null,
    ];
    const occurrences = component.evidence?.occurrences ?? [];
    if (occurrences.length === 0) {
      rows.push([null, ...common, status(get("quantumStatus")), Number(get("uses")), "Used by keys or certificates (see those sheets)", "", "", "", "", ""]);
    }
    for (const occurrence of occurrences) {
      const context = JSON.parse(occurrence.additionalContext ?? "{}") as Record<string, string | number>;
      rows.push([
        priority(context.priority),
        ...common,
        status(String(context.quantumStatus ?? "")),
        Number(get("uses")),
        String(context.resourceName ?? ""),
        String(context.service ?? ""),
        region(String(context.region ?? "")),
        String(context.purpose ?? "").replaceAll("_", " "),
        String(context.recommendedAction ?? ""),
        occurrence.location,
      ]);
    }
  }
  return {
    name: "Algorithms",
    table: true,
    styleFor: priorityFirst,
    rows: rows.sort(byPriority),
    columns: [
      { header: "Priority", width: 10 },
      { header: "Algorithm", width: 24 },
      { header: "Primitive", width: 14 },
      { header: "Parameter set or curve", width: 22 },
      { header: "Classical security (bits)", width: 22 },
      { header: "NIST quantum category", width: 22 },
      { header: "Quantum status", width: 28 },
      { header: "Uses in account", width: 16 },
      { header: "Resource", width: 34 },
      { header: "Service", width: 14 },
      { header: "Region", width: 16 },
      { header: "Purpose", width: 20 },
      { header: "What to do", width: 60, wrap: true },
      { header: "ARN", width: 70 },
    ],
  };
}

/** Columns that end every per-asset sheet. */
const ASSESSMENT_COLUMNS = [
  { header: "Quantum status", width: 28 },
  { header: "Classical status", width: 26 },
  { header: "ISM status", width: 28 },
  { header: "What to do", width: 60, wrap: true },
  { header: "Why", width: 60, wrap: true },
  { header: "Rule", width: 34 },
  { header: "Evidence", width: 40 },
  { header: "ARN", width: 70 },
];
const assessmentCells = (get: (name: string) => string): Cell[] => [
  status(get("quantumStatus")),
  CLASSICAL_LABEL[get("classicalStatus")] ?? get("classicalStatus"),
  POLICY_LABEL[get("policyStatus")] ?? get("policyStatus"),
  get("recommendedAction"),
  get("rationale"),
  get("ruleId"),
  get("evidence"),
  get("resourceArn"),
];

function keySheet(bom: Cbom): SheetSpec {
  const names = new Map(bom.components.map((c) => [c["bom-ref"], c.name]));
  return {
    name: "Keys",
    table: true,
    styleFor: priorityFirst,
    rows: of(bom, "related-crypto-material")
      .map((component) => {
        const get = reader(component.properties);
        const material = component.cryptoProperties.relatedCryptoMaterialProperties ?? {};
        return [
          priority(get("priority")),
          component.name,
          get("service"),
          region(get("region")),
          names.get(String(material.algorithmRef)) ?? "",
          get("keyUsage"),
          get("managedBy") === "aws" ? "AWS" : "Customer",
          get("origin"),
          String(material.state ?? ""),
          ...assessmentCells(get),
        ];
      })
      .sort(byPriority),
    columns: [
      { header: "Priority", width: 10 },
      { header: "Key", width: 38 },
      { header: "Service", width: 12 },
      { header: "Region", width: 16 },
      { header: "Algorithm", width: 20 },
      { header: "Usage", width: 26 },
      { header: "Managed by", width: 14 },
      { header: "Origin", width: 16 },
      { header: "State", width: 14 },
      ...ASSESSMENT_COLUMNS,
    ],
  };
}

function certificateSheet(bom: Cbom): SheetSpec {
  return {
    name: "Certificates",
    table: true,
    styleFor: priorityFirst,
    rows: of(bom, "certificate")
      .map((component) => {
        const get = reader(component.properties);
        const certificate = component.cryptoProperties.certificateProperties ?? {};
        return [
          priority(get("priority")),
          component.name,
          get("service"),
          region(get("region")),
          get("keyAlgorithm"),
          get("signatureAlgorithm"),
          String(certificate.notValidAfter ?? "").slice(0, 10),
          get("status"),
          get("managedBy") === "aws" ? "AWS" : "Customer",
          ...assessmentCells(get),
        ];
      })
      .sort(byPriority),
    columns: [
      { header: "Priority", width: 10 },
      { header: "Certificate", width: 38 },
      { header: "Service", width: 12 },
      { header: "Region", width: 16 },
      { header: "Key algorithm", width: 18 },
      { header: "Signature algorithm", width: 22 },
      { header: "Expires", width: 14 },
      { header: "Status", width: 14 },
      { header: "Managed by", width: 14 },
      ...ASSESSMENT_COLUMNS,
    ],
  };
}

function protocolSheet(bom: Cbom): SheetSpec {
  return {
    name: "Protocols",
    table: true,
    styleFor: priorityFirst,
    rows: of(bom, "protocol")
      .map((component) => {
        const get = reader(component.properties);
        const protocol = component.cryptoProperties.protocolProperties ?? {};
        const suites = (protocol.cipherSuites as { name: string }[] | undefined) ?? [];
        return [
          priority(get("priority")),
          component.name,
          get("service"),
          region(get("region")),
          String(protocol.type ?? "").toUpperCase(),
          String(protocol.version ?? ""),
          get("securityPolicy"),
          get("exposure"),
          get("keyExchangeOffered"),
          suites.map((s) => s.name).join(", "),
          ...assessmentCells(get),
        ];
      })
      .sort(byPriority),
    columns: [
      { header: "Priority", width: 10 },
      { header: "Endpoint", width: 38 },
      { header: "Service", width: 14 },
      { header: "Region", width: 16 },
      { header: "Protocol", width: 10 },
      { header: "Minimum version", width: 16 },
      { header: "Security policy", width: 42 },
      { header: "Exposure", width: 12 },
      { header: "Key exchange offered", width: 40, wrap: true },
      { header: "Cipher suites", width: 50, wrap: true },
      ...ASSESSMENT_COLUMNS,
    ],
  };
}

function coverageSheet(bom: Cbom): SheetSpec {
  const meta = reader(bom.metadata.properties);
  const coverage = reader(bom.properties);
  const rows: Cell[][] = bom.properties
    .filter((p) => p.name === `${NS}:coverage:gap`)
    .map((p) => {
      const [gapRegion, service, reason] = p.value.split("|");
      return ["Service not read", region(gapRegion), service, GAP_LABEL[reason] ?? reason];
    });
  rows.push(
    ["Individual resources not read", "", "", Number(coverage("coverage:resourcesNotRead"))],
    ["CloudTrail events read", "", "", Number(coverage("coverage:cloudTrailEventsRead"))],
    [
      "CloudTrail 5,000 event limit reached in",
      coverage("coverage:cloudTrailTruncatedRegions") || "None",
      "",
      "",
    ],
    ["Regions scanned", meta("regions"), "", ""],
    ["Scan outcome", meta("scanOutcome"), "", ""],
  );
  return {
    name: "Coverage",
    table: true,
    rows,
    styleFor: (_row, column) => (column === 3 ? STYLE.left : undefined),
    columns: [
      { header: "Item", width: 40 },
      { header: "Region", width: 50, wrap: true },
      { header: "Service", width: 18 },
      { header: "Detail", width: 32 },
    ],
  };
}

function coverSheet(bom: Cbom): SheetSpec {
  const meta = reader(bom.metadata.properties);
  const tool = bom.metadata.tools.components[0];
  const count = (type: CbomComponent["cryptoProperties"]["assetType"]) => of(bom, type).length;
  const percent = meta("readiness:percent");
  const ism =
    meta("ismVersion") === "not verified"
      ? "Not yet verified against the ASD ISM. Treat statuses as provisional."
      : `${meta("ismVersion")}, checked ${meta("ismCheckedOn")}`;

  const rows: Cell[][] = [
    ["Cryptographic inventory"],
    [],
    ["AWS account", meta("accountId")],
    ["Scan started", meta("scanStartedAt")],
    ["Produced", bom.metadata.timestamp],
    ["Data source", meta("dataSource")],
    ["Scan outcome", meta("scanOutcome")],
    ["Tool", `${tool.name} ${tool.version}`],
    ["Rules version", meta("rulesVersion")],
    ["ISM check", ism],
    ["CBOM serial number", bom.serialNumber],
    [],
    ["Readiness", percent === "n/a" ? "No in-transit endpoints to count" : `${percent}%`],
    [
      "",
      `${meta("readiness:endpointsReady")} of ${meta("readiness:endpointsTotal")} in-transit endpoints are post-quantum ready`,
    ],
    ["", meta("readiness:definition")],
    [
      "Counted separately",
      `Endpoints with no ready setting from AWS: ${meta("readiness:noReadyOption")}. Of these, offering post-quantum key exchange: ${meta("readiness:noReadyOptionOfferingPostQuantum")}`,
    ],
    [
      "Signatures and certificates",
      meta("signatureReadiness:percent") === "n/a"
        ? "No customer-managed signing keys or certificates found"
        : `${meta("signatureReadiness:percent")}%`,
    ],
    [
      "",
      `${meta("signatureReadiness:ready")} of ${meta("signatureReadiness:total")} customer-managed signing keys and certificates use ML-DSA-65 or ML-DSA-87`,
    ],
    ["", meta("signatureReadiness:definition")],
    [],
    ["Distinct algorithms", count("algorithm")],
    ["Keys", count("related-crypto-material")],
    ["Certificates", count("certificate")],
    ["Protocol endpoints", count("protocol")],
    [],
    ["Priority 1", "Fix first: internet-facing classical key exchange, or broken today"],
    ["Priority 2", "Plan now: internal or VPN classical key exchange"],
    ["Priority 3", "Schedule: classical signatures and certificates"],
    ["Priority 4", "For information"],
  ];
  return {
    name: "Cover",
    table: false,
    rows,
    columns: [
      { header: "", width: 28 },
      { header: "", width: 90, wrap: true },
    ],
    styleFor: (row, column, value) => {
      if (row === 0) return STYLE.title;
      if (column !== 0) return STYLE.left;
      const match = /^Priority (\d)$/.exec(String(value ?? ""));
      return match ? PRIORITY_STYLE[Number(match[1])] : STYLE.label;
    },
  };
}

/** The sheets, in the order section 10 lists them. */
export function workbookSheets(bom: Cbom): SheetSpec[] {
  return [
    coverSheet(bom),
    algorithmSheet(bom),
    keySheet(bom),
    certificateSheet(bom),
    protocolSheet(bom),
    coverageSheet(bom),
  ];
}

export function buildWorkbook(bom: Cbom): Uint8Array<ArrayBuffer> {
  return writeXlsx({
    title: `Cryptographic inventory, ${bom.metadata.component.name}`,
    creator: TOOL_NAME,
    created: new Date(bom.metadata.timestamp),
    sheets: workbookSheets(bom),
  });
}
