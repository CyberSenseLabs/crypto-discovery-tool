import type { PolicyStatus } from "@/lib/models";
import { POLICY_STATUSES, POLICY_STATUS_DISPLAY, type PolicyCounts } from "@/lib/policy-status";

const TONE: Record<PolicyStatus, string> = {
  not_approved: "text-vulnerable",
  approved_until_2030: "text-hybrid",
  meets_target: "text-pq",
  not_assessed: "text-neutral",
};

/** One finding's ISM status as a glyph and label. Never conveyed by colour alone. */
export function PolicyStatusLabel({ status }: { status: PolicyStatus }) {
  return (
    <span className={status === "not_approved" ? "text-vulnerable" : "text-muted"}>
      <span aria-hidden="true" className={TONE[status]}>
        {POLICY_STATUS_DISPLAY[status].glyph}{" "}
      </span>
      {POLICY_STATUS_DISPLAY[status].label}
    </span>
  );
}

/** Every ISM status with its count and what it means. */
export function PolicyCountList({ counts }: { counts: PolicyCounts }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {POLICY_STATUSES.map((status) => (
        <div key={status} className="col-span-2 grid grid-cols-subgrid items-baseline">
          <dd className="text-right font-mono">{counts[status]}</dd>
          <dt className="flex flex-wrap items-baseline gap-x-2">
            <span aria-hidden="true" className={`text-[0.8em] ${TONE[status]}`}>
              {POLICY_STATUS_DISPLAY[status].glyph}
            </span>
            {POLICY_STATUS_DISPLAY[status].label}
            <span className="text-muted">{POLICY_STATUS_DISPLAY[status].meaning}</span>
          </dt>
        </div>
      ))}
    </dl>
  );
}
