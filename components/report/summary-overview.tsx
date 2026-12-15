import { StatusBar, StatusSwatch } from "@/components/results/status-bar";
import { STATUS_DISPLAY } from "@/lib/quantum-status";
import { noReadinessText } from "@/lib/readiness";
import type { ReportSummary } from "@/lib/report";
import { PRIORITY_LABELS, STATUS_ORDER, type Priority, type StatusCounts } from "@/lib/results";

const PRIORITIES: Priority[] = [1, 2, 3, 4];
const PANEL = "flex flex-col gap-3 border border-line p-4";
const HEADING = "text-sm font-semibold";

/**
 * The executive summary as one figure: readiness, the work by priority, and every
 * asset by quantum status. Each number is also written out, so nothing depends on
 * colour or on reading a bar's length.
 */
export function SummaryOverview({
  summary,
  counts,
}: {
  summary: ReportSummary;
  counts: StatusCounts;
}) {
  const { readiness: ready, byPriority, assets } = summary;
  const largest = Math.max(1, ...PRIORITIES.map((p) => byPriority[p]));
  const present = STATUS_ORDER.filter((status) => counts[status] > 0);

  return (
    <figure aria-labelledby="overview-caption" className="flex flex-col gap-3">
      <figcaption id="overview-caption" className="sr-only">
        Overview of the scan: readiness, assets by priority and assets by quantum status
      </figcaption>

      <div className="grid grid-cols-[5fr_7fr] gap-3">
        <div className={PANEL}>
          <h3 className={HEADING}>Readiness</h3>
          {ready.percent === null ? (
            <p className="text-sm text-muted">{noReadinessText(ready)}</p>
          ) : (
            <>
              <p className="display text-5xl leading-none">{ready.percent}%</p>
              <div
                role="img"
                aria-label={`${ready.ready} of ${ready.total} endpoints are post-quantum ready`}
                className="flex h-3 overflow-hidden rounded-sm bg-raised"
              >
                <span
                  style={{ width: `${(ready.ready / ready.total) * 100}%` }}
                  className="bg-accent"
                />
              </div>
              <p className="text-sm text-muted">
                <span className="font-semibold text-foreground">
                  {ready.ready} of {ready.total}
                </span>{" "}
                in-transit endpoints are post-quantum ready
              </p>
            </>
          )}
          {ready.noReadyOption.total > 0 && (
            <p className="text-sm text-muted">
              {ready.noReadyOption.total} more counted separately
            </p>
          )}
        </div>

        <div className={PANEL}>
          <h3 className={HEADING}>Assets by priority</h3>
          <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 text-sm">
            {PRIORITIES.map((priority) => (
              <div key={priority} className="col-span-3 grid grid-cols-subgrid items-center">
                <dt className="whitespace-nowrap">
                  <span className="font-mono">P{priority}</span>{" "}
                  <span className="text-muted">{PRIORITY_LABELS[priority]}</span>
                </dt>
                <dd aria-hidden="true" className="flex h-3">
                  <span
                    style={{ width: `${(byPriority[priority] / largest) * 100}%` }}
                    className={`rounded-r-sm ${priority === 4 ? "bg-neutral" : "bg-foreground"}`}
                  />
                </dd>
                <dd className="text-right font-mono">{byPriority[priority]}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className={PANEL}>
        <h3 className={HEADING}>
          Assets by quantum status{" "}
          <span className="font-normal text-muted">({assets} in total)</span>
        </h3>
        <StatusBar counts={counts} scale={Math.max(1, assets)} label="Overview of all assets" />
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {present.map((status) => (
            <li key={status} className="flex items-baseline gap-1.5">
              <StatusSwatch status={status} />
              <span className="font-mono">{counts[status]}</span>
              <span className="text-muted">{STATUS_DISPLAY[status].label}</span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
