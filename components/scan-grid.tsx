import type { GapReason } from "@/lib/scan/events";
import { GLOBAL_REGION, SCAN_SERVICES, servicesFor } from "@/lib/scan/services";
import { cellKey, type Cell, type ScanState } from "@/lib/scan/state";

export const GAP_REASONS: Record<GapReason, string> = {
  access_denied: "access denied",
  throttled: "rate limited by AWS",
  not_available: "not available in this region",
  error: "could not be read",
};

function CellMark({ cell }: { cell: Cell | undefined }) {
  if (!cell || cell.status === "pending") {
    return (
      <span className="text-line">
        <span aria-hidden="true">·</span>
        <span className="sr-only">Waiting</span>
      </span>
    );
  }
  if (cell.status === "running") {
    return (
      <span className="inline-block size-2 bg-accent motion-safe:animate-pulse">
        <span className="sr-only">Reading</span>
      </span>
    );
  }
  if (cell.status === "gap") {
    return (
      <span className="text-hybrid" title={`Not read: ${GAP_REASONS[cell.reason]}`}>
        <span aria-hidden="true">✕</span>
        <span className="sr-only">Not read: {GAP_REASONS[cell.reason]}</span>
      </span>
    );
  }
  return (
    <span className={cell.count === 0 ? "text-muted/60" : "text-foreground"}>
      {cell.count}
      {cell.skipped > 0 && (
        <span className="text-hybrid" title={`${cell.skipped} could not be read`}>
          <span aria-hidden="true">*</span>
          <span className="sr-only">, {cell.skipped} could not be read</span>
        </span>
      )}
    </span>
  );
}

const CELL = "h-9 w-14 border-b border-l border-line text-center font-mono text-sm";

/** One row per region, one column per service: the scan as a lattice of cells. */
export function ScanGrid({ state }: { state: ScanState }) {
  const regional = SCAN_SERVICES.filter((s) => s.scope === "regional");
  const regions = state.regions.filter((r) => r !== GLOBAL_REGION);
  const hasGlobal = state.regions.includes(GLOBAL_REGION);

  return (
    <div className="flex flex-col gap-6">
      {hasGlobal && (
        <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
          {servicesFor(GLOBAL_REGION).map((service) => (
            <div key={service.id} className="flex items-baseline gap-3">
              <dt className="text-muted">{service.label}, all regions</dt>
              <dd className="font-mono">
                <CellMark cell={state.cells[cellKey(GLOBAL_REGION, service.id)]} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="overflow-x-auto border border-line bg-surface">
        <table className="border-collapse">
          <caption className="sr-only">
            Assets found per region and service. A cross marks a service that could not
            be read.
          </caption>
          <thead>
            <tr>
              <th scope="col" className="h-9 border-b border-line px-4 text-left text-xs font-medium text-muted">
                Region
              </th>
              {regional.map((service) => (
                <th
                  key={service.id}
                  scope="col"
                  className={`${CELL} bg-raised px-1 text-xs font-medium text-muted`}
                >
                  <abbr title={service.label} className="no-underline">
                    {service.short}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {regions.map((region) => (
              <tr key={region}>
                <th
                  scope="row"
                  className="h-9 whitespace-nowrap border-b border-line px-4 text-left font-mono text-sm font-normal"
                >
                  {region}
                </th>
                {regional.map((service) => (
                  <td key={service.id} className={CELL}>
                    <CellMark cell={state.cells[cellKey(region, service.id)]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
        <span>A number is the count of assets found.</span>
        <span>
          <span aria-hidden="true" className="text-hybrid">✕ </span>
          could not be read
        </span>
        <span>
          <span aria-hidden="true" className="text-hybrid">* </span>
          some resources could not be read
        </span>
      </p>
    </div>
  );
}
