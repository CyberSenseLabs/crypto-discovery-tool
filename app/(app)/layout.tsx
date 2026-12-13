import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { UserButton } from "@clerk/nextjs";

const NAV = [
  { href: "/connect", label: "Connect AWS" },
] as const;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Checked here as well as in proxy.ts, so the shell never renders without a session.
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between border-b border-border bg-surface px-6 py-3">
        <div className="flex items-center gap-8">
          <Link href="/connect" className="font-semibold tracking-tight">
            Lattice
          </Link>
          <nav aria-label="Main">
            <ul className="flex gap-4 text-sm text-muted">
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
      <main className="flex flex-1 flex-col p-6">{children}</main>
    </div>
  );
}
