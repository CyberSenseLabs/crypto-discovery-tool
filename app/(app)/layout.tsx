import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { UserButton } from "@clerk/nextjs";
import { Wordmark } from "@/components/site-header";

const NAV = [
  { href: "/connect", label: "Connect AWS" },
  { href: "/scan", label: "Scan" },
  { href: "/results", label: "Results" },
  { href: "/report", label: "Report" },
] as const;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Checked here as well as in proxy.ts, so the shell never renders without a session.
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  return (
    <div className="lattice-texture flex flex-1 flex-col print:block">
      <header className="flex items-center justify-between border-b border-line bg-surface px-6 py-3 md:px-10 print:hidden">
        <div className="flex items-center gap-10">
          <Wordmark href="/connect" />
          <nav aria-label="Main">
            <ul className="flex gap-6 text-sm text-muted">
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="hover:text-foreground">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <UserButton />
      </header>
      <main className="flex flex-1 flex-col px-6 py-10 md:px-10 print:block print:p-0">{children}</main>
    </div>
  );
}
