import type { Metadata } from "next";

export const metadata: Metadata = { title: "Connect AWS | Lattice" };

export default function ConnectPage() {
  return (
    <section className="flex max-w-2xl flex-col gap-3 border border-line bg-surface p-8">
      <h1 className="display text-2xl">Connect AWS</h1>
      <p className="text-muted">
        You are signed in. Connecting an AWS account is not available yet.
      </p>
    </section>
  );
}
