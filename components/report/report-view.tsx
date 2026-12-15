"use client";

import { useEffect, useState } from "react";
import { Report } from "@/components/report/report";
import { Button, ButtonLink } from "@/components/ui/button";
import { cleanMarking } from "@/lib/report";
import { useScanState } from "@/lib/scan/store";

/** Reads the scan held in this tab and shows the report with its print controls. */
export function ReportView() {
  const scan = useScanState();
  const [marking, setMarking] = useState("");
  const ready = scan.phase === "done" || scan.phase === "stopped";

  // The browser offers the page title as the PDF file name.
  useEffect(() => {
    if (!ready) return;
    const previous = document.title;
    const day = (scan.startedAt ?? "").slice(0, 10).replaceAll("-", "");
    document.title = `${scan.accountId ?? "account"}_pqc-readiness_${day}`;
    return () => {
      document.title = previous;
    };
  }, [ready, scan.accountId, scan.startedAt]);

  if (!ready) {
    return (
      <div className="flex flex-col items-start gap-4 border-l-2 border-line pl-4">
        <p className="max-w-xl text-sm">
          {scan.phase === "running"
            ? "The scan is still running. The report is ready when it finishes."
            : "There are no results in this tab. Results are never stored, so a scan has to be run again after the tab is closed or reloaded."}
        </p>
        <ButtonLink href="/scan">
          {scan.phase === "running" ? "Back to the scan" : "Set up a scan"}
        </ButtonLink>
      </div>
    );
  }

  return (
    // Plain blocks in print: not every browser honours a forced page break inside a flex container.
    <div className="flex flex-col gap-6 print:block">
      <div className="flex max-w-[210mm] flex-wrap items-end gap-4 print:hidden">
        <div className="flex min-w-64 flex-1 flex-col gap-1.5">
          <label htmlFor="marking" className="text-sm">
            Classification marking
          </label>
          <input
            id="marking"
            value={marking}
            onChange={(event) => setMarking(event.target.value)}
            maxLength={80}
            autoComplete="off"
            aria-describedby="marking-help"
            className="border border-line bg-ink px-3 py-2 text-sm"
          />
          <p id="marking-help" className="text-xs text-muted">
            Optional. Printed on the cover and at the top and bottom of every page.
          </p>
        </div>
        <Button onClick={() => window.print()}>Print or save as PDF</Button>
        <ButtonLink href="/results" variant="quiet">
          Back to results
        </ButtonLink>
      </div>
      <Report scan={scan} marking={cleanMarking(marking)} />
    </div>
  );
}
