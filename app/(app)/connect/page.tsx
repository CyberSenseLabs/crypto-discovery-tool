import type { Metadata } from "next";

export const metadata: Metadata = { title: "Connect AWS | Lattice" };

export default function ConnectPage() {
  return (
    <section className="flex max-w-2xl flex-col gap-2">
      <h1 className="text-xl font-semibold tracking-tight">Connect AWS</h1>
      <p className="text-sm text-muted">
        You are signed in. Connecting an AWS account is not available yet.
      </p>
    </section>
  );
}
