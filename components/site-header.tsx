import Link from "next/link";

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="display flex items-center gap-2.5 text-lg"
      aria-label="Lattice home"
    >
      {/* Four points of the lattice basis cell. */}
      <svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true">
        <circle cx="3" cy="15" r="2.2" fill="var(--accent)" />
        <circle cx="13" cy="15" r="2.2" fill="var(--muted)" />
        <circle cx="7" cy="3" r="2.2" fill="var(--muted)" />
        <circle cx="17" cy="3" r="2.2" fill="var(--muted)" />
      </svg>
      Lattice
    </Link>
  );
}
