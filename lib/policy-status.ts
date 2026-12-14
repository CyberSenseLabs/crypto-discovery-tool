import { POLICY_STATUS_VALUES, type PolicyStatus } from "@/lib/models";
import type { AssessedFinding } from "@/lib/scan/state";

/** How each ISM status (see lib/models.ts) is shown. Most urgent first. */
export const POLICY_STATUSES = POLICY_STATUS_VALUES;

export interface PolicyStatusDisplay {
  label: string;
  /** A shape that distinguishes the status without colour. */
  glyph: string;
  meaning: string;
}

export const POLICY_STATUS_DISPLAY: Record<PolicyStatus, PolicyStatusDisplay> = {
  not_approved: {
    label: "Not ISM-approved today",
    glyph: "✕",
    meaning: "An algorithm, parameter set or protocol version the ISM does not approve.",
  },
  approved_until_2030: {
    label: "ISM-approved until 2030",
    glyph: "◔",
    meaning: "Approved today, but the ISM withdraws approval after 2030.",
  },
  meets_target: {
    label: "Meets the ISM 2030 target",
    glyph: "✓",
    meaning: "An algorithm and strength the ISM keeps approving beyond 2030.",
  },
  not_assessed: {
    label: "Not assessed against the ISM",
    glyph: "?",
    meaning: "The rules do not give this setting an ISM status.",
  },
};

export type PolicyCounts = Record<PolicyStatus, number>;

export function policyCounts(findings: AssessedFinding[]): PolicyCounts {
  const counts = Object.fromEntries(POLICY_STATUSES.map((s) => [s, 0])) as PolicyCounts;
  for (const { assessment } of findings) counts[assessment.policyStatus] += 1;
  return counts;
}
