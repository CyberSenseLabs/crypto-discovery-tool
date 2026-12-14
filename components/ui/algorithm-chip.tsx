import {
  STATUS_DISPLAY,
  type QuantumStatus,
  type StatusTone,
} from "@/lib/quantum-status";

const TONE_CLASSES: Record<StatusTone, string> = {
  vulnerable: "border-vulnerable/60 bg-vulnerable/10 [--glyph:var(--status-vulnerable)]",
  hybrid: "border-hybrid/60 bg-hybrid/10 [--glyph:var(--status-hybrid)]",
  pq: "border-pq/60 bg-pq/10 [--glyph:var(--status-pq)]",
  neutral: "border-line bg-raised [--glyph:var(--status-neutral)]",
};

/** An algorithm name coloured by quantum status, with a glyph and a spoken label. */
export function AlgorithmChip({
  name,
  status,
  wrap = false,
}: {
  name: string;
  status: QuantumStatus;
  /** Let a long name, such as a security policy, break across lines in a narrow column. */
  wrap?: boolean;
}) {
  const display = STATUS_DISPLAY[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-xs ${wrap ? "wrap-anywhere" : "whitespace-nowrap"} ${TONE_CLASSES[display.tone]}`}
    >
      <span aria-hidden="true" className="text-[0.7em] text-(--glyph)">
        {display.glyph}
      </span>
      {name}
      <span className="sr-only">({display.label})</span>
    </span>
  );
}

/** Key explaining the chip glyphs. Shown wherever chips appear. */
export function StatusLegend({ statuses }: { statuses: QuantumStatus[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
      {statuses.map((status) => {
        const display = STATUS_DISPLAY[status];
        const tone = TONE_CLASSES[display.tone].split(" ").at(-1);
        return (
          <li key={status} className={`flex items-center gap-1.5 ${tone}`}>
            <span aria-hidden="true" className="text-[0.8em] text-(--glyph)">
              {display.glyph}
            </span>
            {display.label}
          </li>
        );
      })}
    </ul>
  );
}
