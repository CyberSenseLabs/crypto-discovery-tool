/**
 * The Lattice mark: four points of the lattice basis cell, one of them lit.
 * Decorative; the name is always written beside it.
 */
export function LatticeMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={(size * 18) / 20}
      viewBox="0 0 20 18"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="3" cy="15" r="2.2" fill="var(--accent)" />
      <circle cx="13" cy="15" r="2.2" fill="var(--muted)" />
      <circle cx="7" cy="3" r="2.2" fill="var(--muted)" />
      <circle cx="17" cy="3" r="2.2" fill="var(--muted)" />
    </svg>
  );
}
