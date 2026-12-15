import type { Finding } from "@/lib/models";
import { QUANTUM_STATUSES, type QuantumStatus } from "@/lib/quantum-status";
import type { CloudTrailRow } from "@/lib/scan/events";
import { SCAN_SERVICES, type ServiceId } from "@/lib/scan/services";
import type { AssessedFinding } from "@/lib/scan/state";

/** Pure helpers that shape scan results for the dashboard and, later, the report. */

export const SERVICE_LABELS = Object.fromEntries(
  SCAN_SERVICES.map((s) => [s.id, s.label]),
) as Record<ServiceId, string>;

export const PRIORITY_LABELS = {
  1: "Fix first",
  2: "Plan now",
  3: "Schedule",
  4: "For information",
} as const;
export type Priority = keyof typeof PRIORITY_LABELS;

/** Most urgent first, so charts and legends read from problem to fine. */
export const STATUS_ORDER: QuantumStatus[] = [
  "vulnerable",
  "unknown",
  "symmetric_weak",
  "hybrid_pq",
  "pq",
  "symmetric_ok",
];

/** The short name shown on a finding's chip, for example "RSA 2048" or a policy name. */
export function assetName(finding: Finding): string {
  if (finding.algorithm === "none") return "Not encrypted";
  if (finding.algorithm && finding.parameter) return `${finding.algorithm} ${finding.parameter}`;
  return finding.algorithm ?? finding.parameter ?? finding.protocol ?? "Unknown";
}

export type StatusCounts = Record<QuantumStatus, number>;

export function statusCounts(findings: AssessedFinding[]): StatusCounts {
  const counts = Object.fromEntries(QUANTUM_STATUSES.map((s) => [s, 0])) as StatusCounts;
  for (const { assessment } of findings) counts[assessment.quantumStatus] += 1;
  return counts;
}

export function countsByService(
  findings: AssessedFinding[],
): { service: ServiceId; total: number; counts: StatusCounts }[] {
  return SCAN_SERVICES.map((service) => {
    const own = findings.filter((f) => f.finding.service === service.id);
    return { service: service.id, total: own.length, counts: statusCounts(own) };
  }).filter((row) => row.total > 0);
}

export interface PriorityAction {
  priority: Priority;
  action: string;
  count: number;
  services: ServiceId[];
}

/** Groups findings that need work (priority 1 to 3) by what to do about them. */
export function priorityActions(findings: AssessedFinding[], limit = 5): PriorityAction[] {
  const groups = new Map<string, PriorityAction>();
  for (const { finding, assessment } of findings) {
    if (assessment.priority === 4) continue;
    const key = `${assessment.priority}|${assessment.recommendedAction}`;
    const group = groups.get(key) ?? {
      priority: assessment.priority,
      action: assessment.recommendedAction,
      count: 0,
      services: [],
    };
    group.count += 1;
    const service = finding.service as ServiceId;
    if (!group.services.includes(service)) group.services.push(service);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.priority - b.priority || b.count - a.count)
    .slice(0, limit);
}

export function sortFindings(findings: AssessedFinding[]): AssessedFinding[] {
  return [...findings].sort(
    (a, b) =>
      a.assessment.priority - b.assessment.priority ||
      a.finding.service.localeCompare(b.finding.service) ||
      a.finding.region.localeCompare(b.finding.region) ||
      a.finding.resourceName.localeCompare(b.finding.resourceName),
  );
}

export interface KeyExchangeSummary {
  total: number;
  byClass: Record<CloudTrailRow["keyExchangeClass"], number>;
  /** Rows merged across regions and principals, largest first. */
  top: {
    eventSource: string;
    keyExchange: string | null;
    keyExchangeClass: CloudTrailRow["keyExchangeClass"];
    tlsVersion: string;
    userAgentFamily: string;
    count: number;
  }[];
}

export function keyExchangeSummary(rows: CloudTrailRow[], limit = 8): KeyExchangeSummary {
  const byClass = { post_quantum: 0, pre_standard: 0, classical: 0, not_logged: 0 };
  const merged = new Map<string, KeyExchangeSummary["top"][number]>();
  for (const row of rows) {
    byClass[row.keyExchangeClass] += row.count;
    const key = [row.eventSource, row.keyExchange, row.tlsVersion, row.userAgentFamily].join("|");
    const existing = merged.get(key);
    if (existing) existing.count += row.count;
    else {
      merged.set(key, {
        eventSource: row.eventSource,
        keyExchange: row.keyExchange,
        keyExchangeClass: row.keyExchangeClass,
        tlsVersion: row.tlsVersion,
        userAgentFamily: row.userAgentFamily,
        count: row.count,
      });
    }
  }
  return {
    total: byClass.post_quantum + byClass.pre_standard + byClass.classical + byClass.not_logged,
    byClass,
    top: [...merged.values()].sort((a, b) => b.count - a.count).slice(0, limit),
  };
}
