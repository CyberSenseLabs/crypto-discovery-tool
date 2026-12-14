"use client";

import { Dashboard } from "@/components/results/dashboard";
import { ButtonLink } from "@/components/ui/button";
import { useScanState } from "@/lib/scan/store";

/** Reads the scan held in this tab and shows the dashboard, or says why it cannot. */
export function ResultsView() {
  const scan = useScanState();

  if (scan.phase === "idle" || scan.phase === "running") {
    return (
      <div className="flex flex-col items-start gap-4 border-l-2 border-line pl-4">
        <p className="max-w-xl text-sm">
          {scan.phase === "running"
            ? "The scan is still running. Results appear here when it finishes."
            : "There are no results in this tab. Results are never stored, so a scan has to be run again after the tab is closed or reloaded."}
        </p>
        <ButtonLink href="/scan">
          {scan.phase === "running" ? "Back to the scan" : "Set up a scan"}
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <p className="text-sm text-muted">
        Account <span className="font-mono text-foreground">{scan.accountId}</span>
        {scan.startedAt && (
          <>
            , scanned{" "}
            <time dateTime={scan.startedAt}>
              {new Date(scan.startedAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
          </>
        )}
        {scan.phase === "stopped" && ". The scan was stopped early, so these results are partial"}
        {scan.mode === "mock" && (
          <span className="text-hybrid">
            <span aria-hidden="true"> ◆ </span>Demonstration data, not a real account
          </span>
        )}
      </p>
      <Dashboard scan={scan} />
    </div>
  );
}
