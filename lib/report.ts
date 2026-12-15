import {
  noReadinessText,
  noReadyOptionSentence,
  readiness,
  signatureReadiness,
  signatureReadinessSentence,
  type Readiness,
  type SignatureReadiness,
} from "@/lib/readiness";
import { sortFindings, type Priority } from "@/lib/results";
import { SCAN_SERVICES, type ServiceId } from "@/lib/scan/services";
import { scanGaps, skippedResources, type AssessedFinding, type ScanState } from "@/lib/scan/state";

/** Pure helpers for the printable report (BUILD_SPEC section 9.1). */

/** Where the report's statements about ASD policy come from, and when they were read. */
export const ISM_SOURCE = {
  title: "ASD Information Security Manual, Guidelines for cryptography",
  url: "https://www.cyber.gov.au/ism/latest/guidelines-for-cryptography",
  planningTitle: "ASD, Planning for post-quantum cryptography",
  planningUrl: "https://www.cyber.gov.au/publication/planning-for-post-quantum-cryptography",
  readOn: "15 December 2026",
} as const;

/**
 * A classification marking as typed by the person printing. Kept to plain
 * characters because it is also written into a print style rule.
 */
export function cleanMarking(text: string): string {
  return text
    .replace(/[^A-Za-z0-9 :/,.()&-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export interface ReportSummary {
  assets: number;
  quantumVulnerable: number;
  /** Weak or broken against today's attackers, whatever the quantum status. */
  brokenToday: number;
  byPriority: Record<Priority, number>;
  readiness: Readiness;
  signatures: SignatureReadiness;
  servicesNotRead: number;
  resourcesNotRead: number;
}

export function reportSummary(scan: ScanState): ReportSummary {
  const byPriority: Record<Priority, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let quantumVulnerable = 0;
  let brokenToday = 0;
  for (const { assessment } of scan.findings) {
    byPriority[assessment.priority] += 1;
    if (assessment.quantumStatus === "vulnerable") quantumVulnerable += 1;
    if (assessment.classicalStatus === "deprecated") brokenToday += 1;
  }
  return {
    assets: scan.findings.length,
    quantumVulnerable,
    brokenToday,
    byPriority,
    readiness: readiness(scan.findings),
    signatures: signatureReadiness(scan.findings),
    servicesNotRead: scanGaps(scan).length,
    resourcesNotRead: skippedResources(scan),
  };
}

/** Findings that need work (priority 1 to 3), grouped by service in scan order. */
export function findingsNeedingWork(
  findings: AssessedFinding[],
): { service: ServiceId; findings: AssessedFinding[] }[] {
  return SCAN_SERVICES.map((service) => ({
    service: service.id,
    findings: sortFindings(
      findings.filter((f) => f.finding.service === service.id && f.assessment.priority < 4),
    ),
  })).filter((group) => group.findings.length > 0);
}

export function formatReportDate(iso: string | null): string {
  if (!iso) return "Date not recorded";
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "long" }).format(new Date(iso));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The executive summary as plain sentences, so it reads the same on screen and in tests. */
export function summarySentences(summary: ReportSummary): string[] {
  const { readiness: ready, byPriority } = summary;
  const sentences: string[] = [];

  sentences.push(
    ready.percent === null
      ? `${noReadinessText(ready)} There is no readiness figure.`
      : `${ready.ready} of ${plural(ready.total, "in-transit endpoint", "in-transit endpoints")} (${ready.percent}%) are post-quantum ready: they offer post-quantum key exchange and accept nothing older than TLS 1.3.`,
  );
  const separate = noReadyOptionSentence(ready);
  if (separate) sentences.push(separate);
  const signatures = signatureReadinessSentence(summary.signatures);
  if (signatures) sentences.push(signatures);
  sentences.push(
    `The scan recorded ${plural(summary.assets, "cryptographic asset", "cryptographic assets")}, of which ${summary.quantumVulnerable} ${summary.quantumVulnerable === 1 ? "relies" : "rely"} on algorithms a future quantum computer could break.`,
  );
  if (summary.brokenToday > 0) {
    sentences.push(
      `${plural(summary.brokenToday, "asset uses", "assets use")} settings that are broken or deprecated today and should be fixed regardless of quantum computing.`,
    );
  }
  const work = byPriority[1] + byPriority[2] + byPriority[3];
  sentences.push(
    work === 0
      ? "Nothing in this scan needs work at priority 1 to 3."
      : `${plural(byPriority[1], "asset is", "assets are")} priority 1 (fix first), ${byPriority[2]} priority 2 (plan now) and ${byPriority[3]} priority 3 (schedule).`,
  );
  if (summary.servicesNotRead + summary.resourcesNotRead > 0) {
    sentences.push(
      `Coverage is incomplete: ${plural(summary.servicesNotRead, "service", "services")} and ${plural(summary.resourcesNotRead, "individual resource", "individual resources")} could not be read, so the figures above may understate the work.`,
    );
  }
  return sentences;
}
