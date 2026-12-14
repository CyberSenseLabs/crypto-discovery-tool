import type { ReactNode } from "react";
import { ReadOnlyPromise } from "@/components/read-only-promise";
import { Wordmark } from "@/components/site-header";

/** Two-column layout for the sign-in and sign-up pages. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <div className="lattice-texture flex flex-1 flex-col">
      <header className="px-6 py-5 md:px-10">
        <Wordmark />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-12 px-6 pb-16 md:flex-row md:gap-24">
        <ReadOnlyPromise />
        <div className="min-h-[28rem]">{children}</div>
      </main>
    </div>
  );
}
