import Link from "next/link";
import { LatticeMark } from "@/components/ui/lattice-mark";

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link
      href={href}
      className="display flex items-center gap-2.5 text-lg"
      aria-label="Lattice home"
    >
      <LatticeMark />
      Lattice
    </Link>
  );
}
