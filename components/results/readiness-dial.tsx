import {
  NOT_READY_REASONS,
  noReadinessText,
  noReadyOptionSentence,
  type Readiness,
} from "@/lib/readiness";

const MAX_POINTS = 48;
const START = 150; // degrees, clockwise from the positive x axis
const SWEEP = 240;
const RADIUS = 92;
const CENTER = { x: 120, y: 112 };

/** How many points to draw and how many of them are lit. */
export function dialPoints(ready: number, total: number): { points: number; lit: number } {
  if (total <= MAX_POINTS) return { points: total, lit: ready };
  let lit = Math.round((ready / total) * MAX_POINTS);
  // Never round a partial result to "none" or "all".
  if (ready > 0) lit = Math.max(lit, 1);
  if (ready < total) lit = Math.min(lit, MAX_POINTS - 1);
  return { points: MAX_POINTS, lit };
}

/**
 * The readiness headline as an arc of lattice points: one point per in-transit
 * endpoint in the percentage, lit when that endpoint is post-quantum ready (see lib/readiness.ts).
 */
export function ReadinessDial({ readiness }: { readiness: Readiness }) {
  const { percent, ready, total, notReady } = readiness;
  const separate = noReadyOptionSentence(readiness);
  const { points, lit } = dialPoints(ready, total);
  const spacing = points > 1 ? (RADIUS * ((SWEEP * Math.PI) / 180)) / (points - 1) : 0;
  const dot = points > 1 ? Math.min(6, Math.max(2, spacing * 0.36)) : 6;

  const label =
    percent === null
      ? `${noReadinessText(readiness)} There is no readiness figure.`
      : `${percent}% ready: ${ready} of ${total} in-transit endpoints are post-quantum ready.`;

  return (
    <figure className="flex flex-col items-center gap-3">
      <svg viewBox="0 0 240 190" role="img" aria-label={label} className="w-full max-w-xs">
        {Array.from({ length: points }, (_, i) => {
          const angle =
            ((START + (points === 1 ? SWEEP / 2 : (SWEEP * i) / (points - 1))) * Math.PI) / 180;
          return (
            <circle
              key={i}
              cx={CENTER.x + RADIUS * Math.cos(angle)}
              cy={CENTER.y + RADIUS * Math.sin(angle)}
              r={dot}
              className={i < lit ? "fill-accent" : "fill-line"}
            />
          );
        })}
        <text
          x={CENTER.x}
          y={CENTER.y + 8}
          textAnchor="middle"
          className="fill-foreground font-mono"
          fontSize="46"
        >
          {percent === null ? "n/a" : `${percent}%`}
        </text>
        <text
          x={CENTER.x}
          y={CENTER.y + 34}
          textAnchor="middle"
          className="fill-muted"
          fontSize="12"
        >
          {percent === null ? readiness.noReadyOption.total > 0 ? "no endpoints counted" : "no endpoints found" : `${ready} of ${total} endpoints`}
        </text>
      </svg>
      <figcaption className="max-w-xs text-center text-sm text-muted">
        In-transit endpoints that offer post-quantum key exchange and accept nothing older
        than TLS 1.3. Key exchange only: signatures and certificates are not in this figure.
        {total > MAX_POINTS && " Each point stands for several endpoints."}
        {notReady.length > 0 && (
          <span className="mt-2 block text-left">
            Not ready:
            {notReady.map(({ reason, count }) => (
              <span key={reason} className="block">
                <span className="font-mono text-foreground">{count}</span>{" "}
                {NOT_READY_REASONS[reason]}
              </span>
            ))}
          </span>
        )}
        {separate && <span className="mt-2 block text-left">{separate}</span>}
      </figcaption>
    </figure>
  );
}
