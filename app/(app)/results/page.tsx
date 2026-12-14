import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { ResultsView } from "@/components/results/results-view";

export const metadata: Metadata = { title: "Results | Lattice" };

export default async function ResultsPage() {
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  return (
    <div className="flex max-w-6xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="display text-3xl">Post-quantum readiness</h1>
        <p className="max-w-2xl text-muted">
          What the scan found, how it stands against a future quantum computer, and
          what to change first. These results exist only in this browser tab.
        </p>
      </header>
      <ResultsView />
    </div>
  );
}
