"use client";

import { useMemo, useState } from "react";
import { PolicyStatusLabel } from "@/components/results/policy-status";
import { PriorityBadge } from "@/components/results/priority-badge";
import { AlgorithmChip } from "@/components/ui/algorithm-chip";
import type { PolicyStatus } from "@/lib/models";
import { POLICY_STATUSES, POLICY_STATUS_DISPLAY } from "@/lib/policy-status";
import { STATUS_DISPLAY, type QuantumStatus } from "@/lib/quantum-status";
import {
  PRIORITY_LABELS,
  SERVICE_LABELS,
  STATUS_ORDER,
  assetName,
  sortFindings,
  type Priority,
} from "@/lib/results";
import { GLOBAL_REGION, type ServiceId } from "@/lib/scan/services";
import type { AssessedFinding } from "@/lib/scan/state";

export interface FindingFilters {
  service: ServiceId | "all";
  priority: Priority | "all";
  status: QuantumStatus | "all";
  policy: PolicyStatus | "all";
}
export const NO_FILTERS: FindingFilters = {
  service: "all",
  priority: "all",
  status: "all",
  policy: "all",
};

const PAGE = 100;
const EXPOSURE = { internet: "Internet-facing", internal: "Internal", unknown: "Not known" };
const SELECT = "border border-line bg-ink px-3 py-2 text-sm";

function Filter<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-muted">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={SELECT}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FindingsTable({
  findings,
  filters,
  onFiltersChange,
}: {
  findings: AssessedFinding[];
  filters: FindingFilters;
  onFiltersChange: (filters: FindingFilters) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const sorted = useMemo(() => sortFindings(findings), [findings]);
  const services = useMemo(
    () => [...new Set(findings.map((f) => f.finding.service as ServiceId))].sort(),
    [findings],
  );

  const visible = sorted.filter(
    ({ finding, assessment }) =>
      (filters.service === "all" || finding.service === filters.service) &&
      (filters.priority === "all" || assessment.priority === filters.priority) &&
      (filters.status === "all" || assessment.quantumStatus === filters.status) &&
      (filters.policy === "all" || assessment.policyStatus === filters.policy),
  );
  const filtered = visible.length !== findings.length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <Filter
          id="filter-service"
          label="Service"
          value={filters.service}
          onChange={(service) => onFiltersChange({ ...filters, service })}
          options={[
            { value: "all", label: "All services" },
            ...services.map((s) => ({ value: s, label: SERVICE_LABELS[s] })),
          ]}
        />
        <Filter
          id="filter-priority"
          label="Priority"
          value={String(filters.priority)}
          onChange={(value) =>
            onFiltersChange({
              ...filters,
              priority: value === "all" ? "all" : (Number(value) as Priority),
            })
          }
          options={[
            { value: "all", label: "All priorities" },
            ...([1, 2, 3, 4] as const).map((p) => ({
              value: String(p),
              label: `P${p} ${PRIORITY_LABELS[p]}`,
            })),
          ]}
        />
        <Filter
          id="filter-status"
          label="Quantum status"
          value={filters.status}
          onChange={(status) => onFiltersChange({ ...filters, status })}
          options={[
            { value: "all", label: "All statuses" },
            ...STATUS_ORDER.map((s) => ({ value: s, label: STATUS_DISPLAY[s].label })),
          ]}
        />
        <Filter
          id="filter-policy"
          label="ISM status"
          value={filters.policy}
          onChange={(policy) => onFiltersChange({ ...filters, policy })}
          options={[
            { value: "all", label: "All ISM statuses" },
            ...POLICY_STATUSES.map((s) => ({ value: s, label: POLICY_STATUS_DISPLAY[s].label })),
          ]}
        />
        {filtered && (
          <button
            type="button"
            onClick={() => onFiltersChange(NO_FILTERS)}
            className="py-2 text-sm text-accent underline-offset-4 hover:underline"
          >
            Clear filters
          </button>
        )}
        <p role="status" className="ml-auto py-2 text-sm text-muted">
          {visible.length} of {findings.length} assets
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="border border-line bg-surface p-6 text-sm text-muted">
          No assets match these filters.
        </p>
      ) : (
        <div className="overflow-x-auto border border-line bg-surface">
          <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
            <thead className="bg-raised text-xs text-muted">
              <tr>
                {["Priority", "Resource", "Algorithm or policy", "Exposure", "What to do"].map(
                  (heading) => (
                    <th key={heading} scope="col" className="px-4 py-2.5 font-medium">
                      {heading}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, shown).map(({ finding, assessment }) => (
                <tr key={finding.findingId} className="border-t border-line align-top">
                  <td className="px-4 py-3">
                    <PriorityBadge priority={assessment.priority} />
                  </td>
                  <td className="max-w-52 px-4 py-3">
                    <p className="truncate font-mono" title={finding.resourceArn}>
                      {finding.resourceName}
                    </p>
                    <p className="text-xs text-muted">
                      {SERVICE_LABELS[finding.service as ServiceId] ?? finding.service},{" "}
                      {finding.region === GLOBAL_REGION ? "all regions" : finding.region}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <AlgorithmChip name={assetName(finding)} status={assessment.quantumStatus} />
                    <p className="mt-1.5 text-xs">
                      <PolicyStatusLabel status={assessment.policyStatus} />
                    </p>
                    {assessment.classicalStatus !== "ok" && (
                      <p className="mt-1.5 text-xs text-vulnerable">
                        <span aria-hidden="true">▲ </span>
                        {assessment.classicalStatus === "deprecated"
                          ? "Broken or deprecated today"
                          : "Weak today"}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-muted">
                    {EXPOSURE[finding.exposure]}
                  </td>
                  <td className="min-w-64 px-4 py-3">
                    <details>
                      <summary className="cursor-pointer">{assessment.recommendedAction}</summary>
                      <p className="mt-2 text-muted">{assessment.rationale}</p>
                      <p className="mt-2 font-mono text-xs text-muted">
                        rule {assessment.ruleId}, from {finding.evidence}
                      </p>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {visible.length > shown && (
        <button
          type="button"
          onClick={() => setShown(shown + PAGE)}
          className="w-fit rounded-sm border border-line px-4 py-2.5 text-sm font-semibold hover:border-muted"
        >
          Show {Math.min(PAGE, visible.length - shown)} more
        </button>
      )}
    </div>
  );
}
