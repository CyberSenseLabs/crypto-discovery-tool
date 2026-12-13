import type { ReactNode } from "react";
import { ReadOnlyPromise } from "@/components/read-only-promise";

/** Two-column layout for the sign-in and sign-up pages. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-12 p-8 md:flex-row md:gap-20">
      <ReadOnlyPromise />
      <div className="min-h-[28rem]">{children}</div>
    </main>
  );
}
