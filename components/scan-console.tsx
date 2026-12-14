"use client";

import { useEffect, useRef, useState } from "react";
import { GAP_REASONS, ScanGrid } from "@/components/scan-grid";
import { ButtonLink } from "@/components/ui/button";
import { ScanStartError, runScan } from "@/lib/scan/client";
import { GLOBAL_REGION, SCAN_SERVICES } from "@/lib/scan/services";
import { scanGaps, skippedResources } from "@/lib/scan/state";
import { dispatchScan, useScanState } from "@/lib/scan/store";

type Setup =
  | { step: "loading" }
  | { step: "ready"; accountId: string; mode: "live" | "mock"; regions: string[] }
  | { step: "error"; message: string };

const WINDOWS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];

const START_ERRORS: Record<string, string> = {
  daily_cap_reached:
    "You have reached today's scan limit. It resets at midnight UTC.",
  not_connected: "No verified role is saved. Connect your AWS account first.",
};

const SERVICE_LABEL = Object.fromEntries(SCAN_SERVICES.map((s) => [s.id, s.label]));
const BUTTON =
  "rounded-sm px-4 py-2.5 text-sm font-semibold disabled:opacity-60";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-mono text-2xl">{value}</dd>
    </div>
  );
}

export function ScanConsole() {
  const scan = useScanState();
  const [setup, setSetup] = useState<Setup>({ step: "loading" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [days, setDays] = useState(7);
  const [startError, setStartError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/scan/regions", { method: "POST" })
      .then(async (response) => {
        const data = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setSetup({
            step: "error",
            message:
              data.error === "not_connected"
                ? START_ERRORS.not_connected
                : "The account's regions could not be listed. Check that the role still exists, then reload.",
          });
          return;
        }
        setSetup({ step: "ready", ...data });
        setSelected(new Set(data.regions));
      })
      .catch(() => {
        if (!cancelled) {
          setSetup({ step: "error", message: "The account's regions could not be listed. Reload to try again." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Results exist only in this tab, so warn before the browser throws them away.
  const holdsResults = scan.phase !== "idle";
  useEffect(() => {
    if (!holdsResults) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [holdsResults]);

  async function start() {
    if (setup.step !== "ready") return;
    setStartError(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      await runScan({
        regions: setup.regions.filter((r) => selected.has(r)),
        cloudTrailDays: days,
        mode: setup.mode,
        dispatch: dispatchScan,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        dispatchScan({ type: "finish", stopped: true });
        return;
      }
      setStartError(
        (error instanceof ScanStartError && START_ERRORS[error.code]) ||
          "The scan could not start. Try again in a moment.",
      );
    }
  }

  const discardNotice = (
    <p className="border-l-2 border-hybrid pl-4 text-sm">
      <span className="font-semibold">Results are kept in this tab only. </span>
      Closing or reloading it discards them. Nothing from a scan is stored on our
      servers.
    </p>
  );

  if (scan.phase === "idle") {
    return (
      <div className="flex flex-col gap-8">
        {discardNotice}

        {setup.step === "loading" && (
          <p role="status" className="text-sm text-muted">
            Listing the regions enabled in your account.
          </p>
        )}
        {setup.step === "error" && (
          <p role="alert" className="border-l-2 border-vulnerable pl-4 text-sm">
            {setup.message}
          </p>
        )}

        {setup.step === "ready" && (
          <form
            className="flex flex-col gap-8"
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <p className="text-sm text-muted">
              Account <span className="font-mono text-foreground">{setup.accountId}</span>
              {setup.mode === "mock" && (
                <span className="text-hybrid">
                  <span aria-hidden="true"> ◆ </span>
                  Demonstration mode: this scan uses example data and makes no AWS
                  calls.
                </span>
              )}
            </p>

            <fieldset className="flex flex-col gap-3">
              <legend className="text-sm font-semibold">Regions</legend>
              <div className="flex gap-4 text-sm">
                <button
                  type="button"
                  className="text-accent underline-offset-4 hover:underline"
                  onClick={() => setSelected(new Set(setup.regions))}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="text-accent underline-offset-4 hover:underline"
                  onClick={() => setSelected(new Set())}
                >
                  Clear
                </button>
                <span className="text-muted">
                  {selected.size} of {setup.regions.length} selected
                </span>
              </div>
              <ul className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-4">
                {setup.regions.map((region) => (
                  <li key={region}>
                    <label className="flex items-center gap-2 font-mono text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-(--accent)"
                        checked={selected.has(region)}
                        onChange={(event) => {
                          const next = new Set(selected);
                          if (event.target.checked) next.add(region);
                          else next.delete(region);
                          setSelected(next);
                        }}
                      />
                      {region}
                    </label>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted">
                CloudFront and S3 are account-wide and are always included.
              </p>
            </fieldset>

            <div className="flex flex-col gap-2">
              <label htmlFor="cloudtrail-window" className="text-sm font-semibold">
                CloudTrail history to read
              </label>
              <select
                id="cloudtrail-window"
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
                className="w-fit border border-line bg-ink px-3 py-2.5 text-sm"
              >
                {WINDOWS.map((w) => (
                  <option key={w.days} value={w.days}>
                    {w.label}
                  </option>
                ))}
              </select>
              <p className="max-w-xl text-sm text-muted">
                Shows which TLS key exchange your callers actually used. At most 5,000
                events are read per region.
              </p>
            </div>

            {startError && (
              <p role="alert" className="border-l-2 border-vulnerable pl-4 text-sm">
                {startError}
              </p>
            )}

            <button
              type="submit"
              disabled={selected.size === 0}
              className={`${BUTTON} w-fit bg-accent text-accent-foreground hover:bg-foreground`}
            >
              Start scan
            </button>
          </form>
        )}
      </div>
    );
  }

  const running = scan.phase === "running";
  const gaps = scanGaps(scan);
  const skipped = skippedResources(scan);
  const pqCalls = scan.cloudTrail.rows
    .filter((row) => row.keyExchangeClass === "post_quantum")
    .reduce((total, row) => total + row.count, 0);

  return (
    <div className="flex flex-col gap-8">
      {discardNotice}

      <div className="flex flex-wrap items-end justify-between gap-6">
        <div role="status" aria-live="polite" className="flex flex-col gap-1">
          <p className="display text-xl">
            {running
              ? "Scanning"
              : scan.phase === "stopped"
                ? "Scan stopped"
                : "Scan complete"}
          </p>
          <p className="text-sm text-muted">
            Account <span className="font-mono text-foreground">{scan.accountId}</span>
            {scan.mode === "mock" && (
              <span className="text-hybrid">
                <span aria-hidden="true"> ◆ </span>Demonstration data
              </span>
            )}
          </p>
        </div>
        {running ? (
          <button
            type="button"
            onClick={() => abort.current?.abort()}
            className={`${BUTTON} border border-line hover:border-muted`}
          >
            Stop scan
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Discard these results and set up a new scan?")) {
                dispatchScan({ type: "reset" });
              }
            }}
            className={`${BUTTON} border border-line hover:border-muted`}
          >
            Discard and scan again
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-6 border-y border-line py-6 md:grid-cols-4">
        <Stat label="Assets found" value={String(scan.findings.length)} />
        <Stat
          label="Regions finished"
          value={`${scan.regionsFinished.filter((r) => r !== GLOBAL_REGION).length} of ${scan.regions.length - 1}`}
        />
        <Stat label="Services not read" value={String(gaps.length)} />
        <Stat
          label="CloudTrail calls with TLS details"
          value={String(scan.cloudTrail.eventsWithTls)}
        />
      </dl>

      <ScanGrid state={scan} />

      {!running && (
        <div className="flex max-w-3xl flex-col gap-6">
          {scan.cloudTrail.eventsWithTls > 0 && (
            <p className="text-sm">
              {pqCalls} of {scan.cloudTrail.eventsWithTls} recorded API calls used a
              post-quantum key exchange.
              {scan.cloudTrail.truncatedRegions.length > 0 &&
                ` The 5,000 event limit was reached in ${scan.cloudTrail.truncatedRegions.join(", ")}.`}
            </p>
          )}

          {(gaps.length > 0 || skipped > 0) && (
            <section className="flex flex-col gap-3">
              <h2 className="display text-lg">Not covered by this scan</h2>
              <p className="text-sm text-muted">
                These are reported as gaps, not as clean results.
              </p>
              <ul className="flex flex-col gap-1 text-sm">
                {gaps.map((gap) => (
                  <li key={`${gap.region}|${gap.service}`}>
                    <span className="font-mono">
                      {gap.region === GLOBAL_REGION ? "all regions" : gap.region}
                    </span>{" "}
                    {SERVICE_LABEL[gap.service]}: {GAP_REASONS[gap.reason]}
                  </li>
                ))}
                {skipped > 0 && (
                  <li>
                    {skipped} individual {skipped === 1 ? "resource" : "resources"}{" "}
                    could not be read.
                  </li>
                )}
              </ul>
            </section>
          )}

          {scan.findings.length > 0 && (
            <ButtonLink href="/results" className="w-fit">
              View results
            </ButtonLink>
          )}
        </div>
      )}
    </div>
  );
}
