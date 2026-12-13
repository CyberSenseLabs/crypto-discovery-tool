import Link from "next/link";

export default function Page() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Lattice</h1>
      <p className="max-w-md text-sm text-muted">
        Cryptographic discovery and post-quantum readiness for AWS, through a
        read-only cross-account role.
      </p>
      <Link
        href="/sign-in"
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
      >
        Sign in
      </Link>
    </main>
  );
}
