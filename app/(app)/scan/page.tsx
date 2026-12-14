import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { ScanConsole } from "@/components/scan-console";
import { ButtonLink } from "@/components/ui/button";
import { getConnection } from "@/lib/aws/connection-store";

export const metadata: Metadata = { title: "Scan | Lattice" };

export default async function ScanPage() {
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  const connection = await getConnection(userId);

  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="display text-3xl">Scan your account</h1>
        <p className="max-w-2xl text-muted">
          The scan reads configuration only: key types, certificate algorithms and TLS
          policies. It never reads key material or secrets and changes nothing.
        </p>
      </header>

      {connection?.roleArn ? (
        <ScanConsole />
      ) : (
        <div className="flex flex-col items-start gap-4 border-l-2 border-line pl-4">
          <p className="text-sm">
            No AWS account is connected yet. Create the read-only role and check it
            first.
          </p>
          <ButtonLink href="/connect">Connect AWS</ButtonLink>
        </div>
      )}
    </div>
  );
}
