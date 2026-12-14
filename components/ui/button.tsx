import Link from "next/link";
import type { ComponentProps } from "react";

const BASE =
  "inline-flex items-center justify-center rounded-sm px-4 py-2.5 text-sm font-semibold transition-colors";

const VARIANTS = {
  primary: "bg-accent text-accent-foreground hover:bg-foreground",
  quiet: "border border-line text-foreground hover:border-muted",
} as const;

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof VARIANTS }) {
  return <Link className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}
