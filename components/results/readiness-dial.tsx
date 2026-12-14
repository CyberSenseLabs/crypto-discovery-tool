import type { Readiness } from "@/lib/readiness";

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
 * endpoint, lit when that endpoint offers post-quantum key exchange.
 */
export function ReadinessDial({ readiness }: { readiness: Readiness }) {
  const { percent, ready, total } = readiness;
  const { points, lit } = dialPoints(ready, total);
  const spacing = points > 1 ? (RADIUS * ((SWEEP * Math.PI) / 180)) / (points - 1) : 0;
  const dot = points > 1 ? Math.min(6, Math.max(2, spacing * 0.36)) : 6;

  const label =
    percent === null
      ? "No in-transit endpoints were found, so there is no readiness figure."
      : `${percent}% ready: ${ready} of ${total} in-transit endpoints offer post-quantum key exchange.`;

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
          {percent === null ? "no endpoints found" : `${ready} of ${total} endpoints`}
        </text>
      </svg>
      <figcaption className="max-w-xs text-center text-sm text-muted">
        In-transit endpoints that offer post-quantum key exchange.
        {total > MAX_POINTS && " Each point stands for several endpoints."}
      </figcaption>
    </figure>
  );
}
