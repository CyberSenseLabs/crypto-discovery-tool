import { STATUS_DISPLAY, type QuantumStatus } from "@/lib/quantum-status";
import { STATUS_ORDER, type StatusCounts } from "@/lib/results";

/** Fill per status. Status is also always given by a glyph and label in the legend. */
const FILL: Record<QuantumStatus, string> = {
  vulnerable: "bg-vulnerable",
  hybrid_pq: "bg-hybrid",
  pq: "bg-pq",
  symmetric_ok: "bg-[#4a5f80]",
  symmetric_weak: "bg-neutral",
  unknown:
    "bg-[repeating-linear-gradient(135deg,var(--status-neutral)_0_2px,transparent_2px_6px)] outline outline-1 -outline-offset-1 outline-neutral",
};
export const GLYPH_TONE: Record<QuantumStatus, string> = {
  vulnerable: "text-vulnerable",
  hybrid_pq: "text-hybrid",
  pq: "text-pq",
  symmetric_ok: "text-neutral",
  symmetric_weak: "text-neutral",
  unknown: "text-neutral",
};

export const statusSummary = (counts: StatusCounts) =>
  STATUS_ORDER.filter((s) => counts[s] > 0)
    .map((s) => `${counts[s]} ${STATUS_DISPLAY[s].label.toLowerCase()}`)
    .join(", ");

/** The bar's fill for one status, so a legend entry can be matched to its segment. */
export function StatusSwatch({ status }: { status: QuantumStatus }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-4 shrink-0 self-center rounded-sm ${FILL[status]}`}
    />
  );
}

/** One stacked bar. `scale` is the count that fills the full width. */
export function StatusBar({
  counts,
  scale,
  label,
}: {
  counts: StatusCounts;
  scale: number;
  label: string;
}) {
  const present = STATUS_ORDER.filter((s) => counts[s] > 0);
  return (
    <div
      role="img"
      aria-label={`${label}: ${statusSummary(counts) || "nothing found"}`}
      className="flex h-3 gap-0.5"
    >
      {present.map((status, i) => (
        <span
          key={status}
          title={`${STATUS_DISPLAY[status].label}: ${counts[status]}`}
          style={{ width: `${(counts[status] / scale) * 100}%` }}
          className={`min-w-1 ${FILL[status]} ${i === 0 ? "rounded-l-sm" : ""} ${
            i === present.length - 1 ? "rounded-r-sm" : ""
          }`}
        />
      ))}
    </div>
  );
}

/** Legend and table view in one: every status with its glyph, label and count. */
export function StatusCountList({ counts }: { counts: StatusCounts }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {STATUS_ORDER.map((status) => (
        <div key={status} className="col-span-2 grid grid-cols-subgrid items-baseline">
          <dd className="text-right font-mono">{counts[status]}</dd>
          <dt className="flex items-baseline gap-2 text-muted">
            <StatusSwatch status={status} />
            <span aria-hidden="true" className={`text-[0.8em] ${GLYPH_TONE[status]}`}>
              {STATUS_DISPLAY[status].glyph}
            </span>
            {STATUS_DISPLAY[status].label}
          </dt>
        </div>
      ))}
    </dl>
  );
}
