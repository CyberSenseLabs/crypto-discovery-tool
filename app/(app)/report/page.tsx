import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { ReportView } from "@/components/report/report-view";

export const metadata: Metadata = { title: "Report | Lattice" };

export default async function ReportPage() {
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();

  return <ReportView />;
}
