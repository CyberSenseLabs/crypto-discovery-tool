import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { clerkAppearance } from "@/lib/clerk-appearance";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lattice",
  description:
    "Read-only cryptographic discovery and post-quantum readiness reporting for AWS.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {/* `dynamic` renders per request so the CSP nonce from proxy.ts is applied. */}
        <ClerkProvider
          dynamic
          appearance={clerkAppearance}
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/connect"
          signUpFallbackRedirectUrl="/connect"
          telemetry={false}
        >
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
