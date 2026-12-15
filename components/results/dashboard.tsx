"use client";

import { useRef, useState } from "react";
import { ExportPanel } from "@/components/results/export-panel";
import {
  FindingsTable,
  NO_FILTERS,
  type FindingFilters,
} from "@/components/results/findings-table";
import { PolicyCountList } from "@/components/results/policy-status";
import { PriorityBadge } from "@/components/results/priority-badge";
import { ReadinessDial } from "@/components/results/readiness-dial";
import { SignatureReadinessPanel } from "@/components/results/signature-readiness";
import { StatusBar, StatusCountList } from "@/components/results/status-bar";
import { GAP_REASONS } from "@/components/scan-grid";
import { policyCounts } from "@/lib/policy-status";
import { readiness, signatureReadiness } from "@/lib/readiness";
import {
  SERVICE_LABELS,
  countsByService,
  keyExchangeSummary,
  priorityActions,
  statusCounts,
} from "@/lib/results";
import { GLOBAL_REGION } from "@/lib/scan/services";
import { scanGaps, skippedResources, type ScanState } from "@/lib/scan/state";

const KEY_EXCHANGE_CLASS = {
  post_quantum: { label: "Post-quantum or hybrid", fill: "bg-pq", glyph: "●", tone: "text-pq" },
  pre_standard: {
    label: "Pre-standard Kyber",
    fill: "bg-hybrid",
    glyph: "◆",
    tone: "text-hybrid",
  },
  classical: { label: "Classical", fill: "bg-vulnerable", glyph: "▲", tone: "text-vulnerable" },
  not_logged: {
    label: "Not logged by the service",
    fill: "bg-neutral",
    glyph: "?",
    tone: "text-neutral",
  },
} as const;
const CLASS_ORDER = ["classical", "pre_standard", "not_logged", "post_quantum"] as const;

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5 border-t border-line pt-8">
      <div className="flex flex-col gap-1">
        <h2 className="display text-xl">{title}</h2>
        {note && <p className="max-w-2xl text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** The results dashboard. It renders only from the scan state it is given. */
export function Dashboard({ scan }: { scan: ScanState }) {
  const [filters, setFilters] = useState<FindingFilters>(NO_FILTERS);
  const tableRef = useRef<HTMLDivElement>(null);

  const ready = readiness(scan.findings);
  const counts = statusCounts(scan.findings);
  const services = countsByService(scan.findings);
  const largest = Math.max(1, ...services.map((s) => s.total));
  const actions = priorityActions(scan.findings);
  const exchange = keyExchangeSummary(scan.cloudTrail.rows);
  const gaps = scanGaps(scan);
  const skipped = skippedResources(scan);

  function showPriority(priority: FindingFilters["priority"]) {
    setFilters({ ...NO_FILTERS, priority });
    tableRef.current?.scrollIntoView({ block: "start" });
    tableRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className="flex flex-col gap-10">
      <div className="grid gap-10 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-8">
          <ReadinessDial readiness={ready} />
          <SignatureReadinessPanel figure={signatureReadiness(scan.findings)} />
        </div>

        <div className="flex flex-col gap-4">
          <h2 className="display text-xl">Priority actions</h2>
          {actions.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing in this scan needs work at priority 1 to 3.
            </p>
          ) : (
            <ol className="flex flex-col">
              {actions.map((action) => (
                <li
                  key={`${action.priority}|${action.action}`}
                  className="grid gap-x-5 gap-y-1 border-t border-line py-3 sm:grid-cols-[3rem_minmax(0,1fr)_auto]"
                >
                  <PriorityBadge priority={action.priority} />
                  <div className="flex flex-col gap-1">
                    <p className="text-sm">{action.action}</p>
                    <p className="text-xs text-muted">
                      {action.services.map((s) => SERVICE_LABELS[s]).join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => showPriority(action.priority)}
                    className="h-fit text-left text-sm text-accent underline-offset-4 hover:underline sm:text-right"
                  >
                    {action.count} {action.count === 1 ? "asset" : "assets"}
                    <span className="sr-only">: show priority {action.priority} in the table</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <ExportPanel scan={scan} />

      <Section title="Assets by quantum status">
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="flex flex-col gap-5">
            <StatusBar counts={counts} scale={Math.max(1, scan.findings.length)} label="All assets" />
            <StatusCountList counts={counts} />
          </div>
          <table className="h-fit w-full border-collapse text-sm">
            <caption className="sr-only">Assets per service, split by quantum status</caption>
            <tbody>
              {services.map((row) => (
                <tr key={row.service}>
                  <th scope="row" className="w-44 py-1.5 pr-4 text-left font-normal text-muted">
                    {SERVICE_LABELS[row.service]}
                  </th>
                  <td className="py-1.5">
                    <StatusBar
                      counts={row.counts}
                      scale={largest}
                      label={SERVICE_LABELS[row.service]}
                    />
                  </td>
                  <td className="w-12 py-1.5 pl-3 text-right font-mono">{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Assets against the ISM"
        note="Where each asset stands against the ASD Information Security Manual, Guidelines for cryptography. Use the ISM status filter in the findings table to list them."
      >
        <PolicyCountList counts={policyCounts(scan.findings)} />
      </Section>

      <Section
        title="Key exchange your callers used"
        note="From CloudTrail management events with TLS details. This shows what clients negotiated when calling AWS APIs, which can lag behind what your endpoints offer."
      >
        {exchange.total === 0 ? (
          <p className="text-sm text-muted">
            No CloudTrail events with TLS details were read in this scan.
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            <div
              role="img"
              aria-label={CLASS_ORDER.map(
                (c) => `${exchange.byClass[c]} ${KEY_EXCHANGE_CLASS[c].label.toLowerCase()}`,
              ).join(", ")}
              className="flex h-3 max-w-2xl gap-0.5"
            >
              {CLASS_ORDER.filter((c) => exchange.byClass[c] > 0).map((c) => (
                <span
                  key={c}
                  title={`${KEY_EXCHANGE_CLASS[c].label}: ${exchange.byClass[c]}`}
                  style={{ width: `${(exchange.byClass[c] / exchange.total) * 100}%` }}
                  className={`min-w-1 first:rounded-l-sm last:rounded-r-sm ${KEY_EXCHANGE_CLASS[c].fill}`}
                />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
              {CLASS_ORDER.map((c) => (
                <li key={c} className="flex items-baseline gap-2">
                  <span aria-hidden="true" className={`text-[0.8em] ${KEY_EXCHANGE_CLASS[c].tone}`}>
                    {KEY_EXCHANGE_CLASS[c].glyph}
                  </span>
                  <span className="font-mono">{exchange.byClass[c]}</span>
                  <span className="text-muted">{KEY_EXCHANGE_CLASS[c].label}</span>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto border border-line bg-surface">
              <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                <thead className="bg-raised text-xs text-muted">
                  <tr>
                    {["Calls", "AWS service", "Key exchange", "TLS", "Client"].map((h) => (
                      <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {exchange.top.map((row) => (
                    <tr
                      key={[row.eventSource, row.keyExchange, row.tlsVersion, row.userAgentFamily].join("|")}
                      className="border-t border-line"
                    >
                      <td className="px-4 py-2.5 font-mono">{row.count}</td>
                      <td className="px-4 py-2.5 font-mono">{row.eventSource}</td>
                      <td className="px-4 py-2.5">
                        <span
                          aria-hidden="true"
                          className={`mr-2 text-[0.8em] ${KEY_EXCHANGE_CLASS[row.keyExchangeClass].tone}`}
                        >
                          {KEY_EXCHANGE_CLASS[row.keyExchangeClass].glyph}
                        </span>
                        <span className="font-mono">{row.keyExchange ?? "not logged"}</span>
                        <span className="sr-only">
                          {" "}
                          ({KEY_EXCHANGE_CLASS[row.keyExchangeClass].label})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono">{row.tlsVersion}</td>
                      <td className="px-4 py-2.5 text-muted">{row.userAgentFamily}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {scan.cloudTrail.truncatedRegions.length > 0 && (
              <p className="text-sm text-muted">
                The 5,000 event limit was reached in{" "}
                {scan.cloudTrail.truncatedRegions.join(", ")}, so older events there were
                not read.
              </p>
            )}
          </div>
        )}
      </Section>

      <Section title="Findings">
        <div ref={tableRef} tabIndex={-1} className="scroll-mt-6 outline-none">
          <FindingsTable findings={scan.findings} filters={filters} onFiltersChange={setFilters} />
        </div>
      </Section>

      <Section
        title="Coverage and limits"
        note="Anything listed here was not read, so it is missing from the figures above."
      >
        {gaps.length === 0 && skipped === 0 ? (
          <p className="text-sm">Every selected service and region was read.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {gaps.map((gap) => (
              <li key={`${gap.region}|${gap.service}`}>
                <span className="font-mono">
                  {gap.region === GLOBAL_REGION ? "all regions" : gap.region}
                </span>{" "}
                {SERVICE_LABELS[gap.service]}: {GAP_REASONS[gap.reason]}
              </li>
            ))}
            {skipped > 0 && (
              <li>
                {skipped} individual {skipped === 1 ? "resource" : "resources"} could not
                be read.
              </li>
            )}
          </ul>
        )}
        <p className="max-w-2xl text-sm text-muted">
          {scan.rules ? `Assessed with rules version ${scan.rules.version}. ` : ""}
          {scan.rules?.ismVersion && scan.rules.ismCheckedOn
            ? `Checked against ${scan.rules.ismVersion} on ${scan.rules.ismCheckedOn}.`
            : "These rules have not yet been checked against the ASD Information Security Manual, so treat the statuses as provisional."}
        </p>
      </Section>
    </div>
  );
}
