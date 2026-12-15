import { cloneElement } from "react";
import { PolicyCountList, PolicyStatusLabel } from "@/components/results/policy-status";
import { PriorityBadge } from "@/components/results/priority-badge";
import { ReadinessDial } from "@/components/results/readiness-dial";
import { SignatureReadinessPanel } from "@/components/results/signature-readiness";
import { StatusBar, StatusCountList } from "@/components/results/status-bar";
import { GAP_REASONS } from "@/components/scan-grid";
import { SummaryOverview } from "@/components/report/summary-overview";
import { AlgorithmChip } from "@/components/ui/algorithm-chip";
import { LatticeMark } from "@/components/ui/lattice-mark";
import { POLICY_STATUS_DISPLAY, policyCounts } from "@/lib/policy-status";
import { STATUS_DISPLAY } from "@/lib/quantum-status";
import {
  ISM_SOURCE,
  findingsNeedingWork,
  formatReportDate,
  reportSummary,
  summarySentences,
} from "@/lib/report";
import {
  PRIORITY_LABELS,
  SERVICE_LABELS,
  assetName,
  keyExchangeSummary,
  priorityActions,
  sortFindings,
  statusCounts,
  type Priority,
} from "@/lib/results";
import { GLOBAL_REGION, SCAN_SERVICES, type ServiceId } from "@/lib/scan/services";
import { scanGaps, type ScanState } from "@/lib/scan/state";
import { TOOL_NAME, TOOL_VERSION } from "@/lib/version";

const CLASSICAL = { ok: "", weak: "Weak today", deprecated: "Broken or deprecated today" } as const;
const PRIORITY_MEANING: Record<Priority, string> = {
  1: "Internet-facing classical key exchange, or anything broken today",
  2: "Internal or VPN classical key exchange",
  3: "Classical signatures and certificates",
  4: "Symmetric and hash settings below the long-term bar, and items for information",
};
const KEY_EXCHANGE_LABEL = {
  post_quantum: "Post-quantum or hybrid",
  pre_standard: "Pre-standard Kyber",
  classical: "Classical",
  not_logged: "Not logged by the service",
} as const;

const TH = "border-b border-foreground py-1.5 pr-3 text-left align-bottom text-xs font-semibold";
const TD = "border-b border-line py-1.5 pr-3 align-top";
const regionName = (region: string) => (region === GLOBAL_REGION ? "All regions" : region);

/** The numbered sections, in the order BUILD_SPEC section 9.1 sets. The contents page lists them. */
const SECTIONS = [
  { id: "summary", title: "Executive summary" },
  { id: "why", title: "Why this matters" },
  { id: "readiness", title: "Readiness at a glance" },
  { id: "actions", title: "Priority actions" },
  { id: "findings", title: "Findings by service" },
  { id: "coverage", title: "Coverage and limits" },
  { id: "method", title: "Method" },
  { id: "appendix", title: "Appendix: inventory" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

const H2 = "display border-b-2 border-foreground pb-2 text-xl";

/**
 * A top-level section. Each one starts a new printed page. A footnote prints at the
 * foot of the section's last page.
 */
function Section({
  id,
  footnote,
  children,
}: {
  id: SectionId;
  footnote?: React.ReactNode;
  children: React.ReactNode;
}) {
  const index = SECTIONS.findIndex((section) => section.id === id);
  return (
    <section
      aria-labelledby={id}
      className={`report-section flex flex-col gap-4 ${footnote ? "has-footnote" : ""}`}
    >
      <div className="report-flow flex flex-col gap-4">
        <h2 id={id} className={H2}>
          {index + 1}. {SECTIONS[index].title}
        </h2>
        {children}
      </div>
      {footnote}
    </section>
  );
}

/** The raised number in the text that points to a footnote. */
function FootnoteMark({ number }: { number: number }) {
  return (
    <sup className="text-[0.7em] leading-none">
      <a href={`#footnote-${number}`} aria-label={`Footnote ${number}`}>
        {number}
      </a>
    </sup>
  );
}

/** A note at the foot of a section. It never splits across two printed pages. */
function Footnote({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <div
      id={`footnote-${number}`}
      role="note"
      aria-label={`Footnote ${number}`}
      className="footnote keep-together text-xs text-muted"
    >
      <p className="border-t border-line pt-2">
        <sup className="text-[0.8em] leading-none">{number}</sup> {children}
      </p>
    </div>
  );
}

/**
 * Table rows grouped so a page break never strands one row. Up to three rows stay
 * whole; a longer table keeps its first two and last two rows together and may break
 * between the rest.
 */
function Rows({ children }: { children: React.ReactElement[] }) {
  if (children.length <= 3) return <tbody className="keep-together">{children}</tbody>;
  return (
    <>
      <tbody className="keep-together">{children.slice(0, 2)}</tbody>
      {children.length > 4 && <tbody>{children.slice(2, -2)}</tbody>}
      <tbody className="keep-together">{children.slice(-2)}</tbody>
    </>
  );
}

interface Column {
  label: string;
  /** A CSS length or percentage, or "1fr" for the column that takes the rest. */
  width: string;
  alignRight?: boolean;
}

/**
 * A table that can run over several pages. The title prints above the column headings
 * and repeats with them; on screen the caller shows its own heading. The headings are
 * also placed, hidden, in the first row for Safari (see `long-table` in app/globals.css).
 */
function LongTable({
  columns,
  title,
  className,
  children,
  ...labels
}: {
  columns: readonly Column[];
  title?: React.ReactNode;
  className: string;
  children: React.ReactElement<React.ComponentProps<"tr">>[];
  "aria-labelledby"?: string;
}) {
  const heading = (column: Column) => `${TH} ${column.alignRight ? "text-right" : ""}`;
  const titleClass = "pb-1 text-left text-base font-semibold";
  const [first, ...rest] = children;
  const rows = first
    ? [
        cloneElement(
          first,
          undefined,
          title && (
            <td aria-hidden="true" colSpan={columns.length} className={`first-row-heading ${titleClass}`}>
              {title}
            </td>
          ),
          columns.map((column) => (
            <td key={column.label} aria-hidden="true" className={`first-row-heading ${heading(column)}`}>
              {column.label}
            </td>
          )),
          first.props.children,
        ),
        ...rest,
      ]
    : [];
  return (
    <table
      {...labels}
      className={`long-table ${className}`}
      style={{ "--columns": columns.map((c) => c.width).join(" ") } as React.CSSProperties}
    >
      <colgroup>
        {columns.map((column) => (
          <col key={column.label} style={column.width === "1fr" ? undefined : { width: column.width }} />
        ))}
      </colgroup>
      <thead>
        {title && (
          <tr aria-hidden="true" className="hidden print:table-row">
            <th colSpan={columns.length} className={titleClass}>{title}</th>
          </tr>
        )}
        <tr>
          {columns.map((column) => (
            <th key={column.label} scope="col" className={heading(column)}>{column.label}</th>
          ))}
        </tr>
      </thead>
      <Rows>{rows}</Rows>
    </table>
  );
}

const ACTION_COLUMNS: Column[] = [
  { label: "Priority", width: "4rem" },
  { label: "What to do", width: "1fr" },
  { label: "Assets", width: "4rem", alignRight: true },
  { label: "Services", width: "12rem" },
];
const FINDING_COLUMNS: Column[] = [
  { label: "Priority", width: "8%" },
  { label: "Resource", width: "25%" },
  { label: "Found", width: "23%" },
  { label: "What to do, and why", width: "1fr" },
];
const INVENTORY_COLUMNS: Column[] = [
  { label: "P", width: "5%" },
  { label: "Service", width: "17%" },
  { label: "Resource", width: "1fr" },
  { label: "Asset", width: "24%" },
  { label: "Quantum status", width: "19%" },
];

/** A long identifier that may wrap after a slash, colon or dot before it breaks mid-word. */
function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[/:.])(?=[^/:.])/);
  // Bare text and <wbr> only, so the name stays one run of text for search and copy.
  return parts.flatMap((part, i) => (i > 0 ? [<wbr key={i} />, part] : [part]));
}

/** A link whose address is also printed, since paper cannot be clicked. */
function PrintedLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <span>
      <a href={href} className="text-accent underline underline-offset-2">
        {children}
      </a>{" "}
      <span className="font-mono wrap-anywhere text-muted">(<Breakable text={href} />)</span>
    </span>
  );
}

/**
 * The printable readiness report. It renders only from the scan it is given, in the
 * section order BUILD_SPEC section 9.1 sets.
 */
export function Report({ scan, marking }: { scan: ScanState; marking: string }) {
  const summary = reportSummary(scan);
  const ready = summary.readiness;
  const counts = statusCounts(scan.findings);
  const actions = priorityActions(scan.findings, 50);
  const groups = findingsNeedingWork(scan.findings);
  const exchange = keyExchangeSummary(scan.cloudTrail.rows);
  const gaps = scanGaps(scan);
  const regions = scan.regions.filter((r) => r !== GLOBAL_REGION);
  const inventory = sortFindings(scan.findings);
  const ism = scan.rules?.ismVersion
    ? `Rules version ${scan.rules.version}, checked against ${scan.rules.ismVersion} on ${scan.rules.ismCheckedOn}.`
    : `Rules version ${scan.rules?.version ?? "unknown"}. These rules have not yet been checked against the ASD Information Security Manual, so every status in this report is provisional.`;

  return (
    <article className="report">
      {/* Repeats the marking at the top and bottom of every printed page. */}
      {marking && (
        <style>{`@page { @top-center { content: "${marking}"; font: 700 9pt system-ui, sans-serif; color: #111a28; } @bottom-center { content: "${marking}"; font: 700 9pt system-ui, sans-serif; color: #111a28; } }`}</style>
      )}

      <section aria-labelledby="report-title" className="report-section report-cover flex min-h-[220mm] flex-col gap-10">
        {marking && <p className="text-center text-sm font-bold print:hidden">{marking}</p>}
        <p className="display flex items-center gap-3 text-2xl">
          <LatticeMark size={34} />
          Lattice
        </p>
        <div className="mt-[30mm] flex flex-col gap-4">
          <h1 id="report-title" className="display text-4xl">
            Post-quantum readiness report
          </h1>
          <p className="max-w-xl text-lg text-muted">
            Where this AWS account uses cryptography, how it stands against a future quantum
            computer, and what to change first.
          </p>
        </div>
        <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 border-t-2 border-foreground pt-4 text-sm">
          <dt className="text-muted">AWS account</dt>
          <dd className="font-mono">{scan.accountId ?? "Not recorded"}</dd>
          <dt className="text-muted">Scan date</dt>
          <dd>{formatReportDate(scan.startedAt)}</dd>
          <dt className="text-muted">Tool</dt>
          <dd>
            {TOOL_NAME} {TOOL_VERSION}
          </dd>
          <dt className="text-muted">Classification</dt>
          <dd>{marking || "No marking set"}</dd>
          {scan.mode === "mock" && (
            <>
              <dt className="text-muted">Data source</dt>
              <dd className="font-semibold">Demonstration data, not a real account</dd>
            </>
          )}
          {scan.phase === "stopped" && (
            <>
              <dt className="text-muted">Scan outcome</dt>
              <dd className="font-semibold">Stopped early, so this report is partial</dd>
            </>
          )}
        </dl>
      </section>

      {/* No page numbers: browsers cannot yet look up the page a link lands on. */}
      <nav aria-labelledby="contents" className="report-section flex flex-col gap-4">
        <h2 id="contents" className={H2}>
          Contents
        </h2>
        <ol className="flex flex-col">
          {SECTIONS.map((section, i) => (
            <li key={section.id} className="border-b border-line py-2.5">
              <a href={`#${section.id}`} className="flex gap-3">
                <span className="w-6 font-mono text-muted">{i + 1}.</span>{" "}
                <span className="font-semibold">{section.title}</span>
              </a>
              {section.id === "findings" && groups.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1 pl-9 text-sm">
                  {groups.map((group) => (
                    <li key={group.service}>
                      <a href={`#findings-${group.service}`}>
                        {SERVICE_LABELS[group.service]}{" "}
                        <span className="text-muted">({group.findings.length})</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <Section id="summary" footnote={<Footnote number={1}>{ism}</Footnote>}>
        <SummaryOverview summary={summary} counts={counts} />
        <ul className="flex list-disc flex-col gap-1.5 pl-5 print:text-sm">
          {summarySentences(summary).map((sentence, i) => (
            <li key={sentence}>
              {sentence}
              {i === 0 && <FootnoteMark number={1} />}
            </li>
          ))}
        </ul>
        {actions.length > 0 && (
          <div className="keep-together flex flex-col gap-2">
            <h3 className="font-semibold">Start here</h3>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 print:text-sm">
              {actions.slice(0, 3).map((action) => (
                <li key={`${action.priority}|${action.action}`}>
                  {action.action}{" "}
                  <span className="text-muted">
                    (priority {action.priority}, {action.count}{" "}
                    {action.count === 1 ? "asset" : "assets"})
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </Section>

      <Section
        id="why"
        footnote={
          <Footnote number={2}>
            Source: <PrintedLink href={ISM_SOURCE.url}>{ISM_SOURCE.title}</PrintedLink>, read on{" "}
            {ISM_SOURCE.readOn}. For planning guidance see{" "}
            <PrintedLink href={ISM_SOURCE.planningUrl}>{ISM_SOURCE.planningTitle}</PrintedLink>.
            Check the current manual before relying on this summary.
          </Footnote>
        }
      >
        <div className="flex max-w-2xl flex-col gap-3">
          <p>
            A large enough quantum computer would break the public-key algorithms that protect
            most network traffic and digital signatures today: RSA, Diffie-Hellman, ECDH and ECDSA.
            Traffic recorded now can be decrypted once such a machine exists, so information that
            must stay confidential for years is already at risk.
          </p>
          <p>
            The ASD Information Security Manual says DH, ECDH, ECDSA and RSA will not be approved
            beyond 2030. It approves ML-KEM for key establishment and ML-DSA for digital
            signatures, prefers ML-KEM-1024 and ML-DSA-87, and expects a post-quantum transition
            plan to be developed, implemented and maintained. ML-KEM-768 and ML-DSA-65 are
            approved only until 2030, and ML-KEM-512 and ML-DSA-44 are not approved at all. The
            manual also withdraws approval of AES-128, AES-192, SHA-224 and SHA-256 after 2030.
            <FootnoteMark number={2} />
          </p>
          <p>
            ASD&apos;s planning guidance sets three milestones: have a transition plan by the end
            of 2026, have started the transition by the end of 2028, and complete it by the end
            of 2030.
            <FootnoteMark number={2} />
          </p>
          <p>
            The manual does not recommend hybrid schemes, which pair a traditional algorithm with
            a post-quantum one, but does not prohibit them. Most AWS services offer post-quantum
            key exchange as a hybrid today. This report counts a hybrid endpoint towards
            readiness, and treats hybrid as an interim state on the way to ML-KEM alone.
          </p>
        </div>
      </Section>

      <Section id="readiness">
        <div className="keep-together grid grid-cols-[14rem_1fr] items-start gap-8">
          <ReadinessDial readiness={ready} />
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              Readiness is the percentage of in-transit endpoints (load balancer listeners,
              CloudFront distributions, API Gateway domains, VPN tunnels and Transfer Family
              servers) that offer post-quantum key exchange and accept nothing older than TLS
              1.3, the only version with post-quantum key exchange. A VPN tunnel counts only
              when an ML-KEM round is required on both phases, and ML-KEM-512 does not count.
              It is rounded down, so 100% means every endpoint counted.
            </p>
            <p className="text-sm">
              Endpoints of a service for which AWS offers no ready setting are left out of the
              percentage and counted separately, because their owner cannot fix them. They are
              still listed in the findings.
            </p>
            <p className="text-sm">
              The figure covers key exchange only. Signatures and certificates have their own
              figure below.
            </p>
            {ready.byService.length > 0 && (
              <table className="text-sm">
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Service</th>
                    <th scope="col" className={`${TH} text-right`}>Ready</th>
                    <th scope="col" className={`${TH} text-right`}>Endpoints</th>
                  </tr>
                </thead>
                <tbody>
                  {ready.byService.map((row) => (
                    <tr key={row.service}>
                      <td className={TD}>{SERVICE_LABELS[row.service]}</td>
                      <td className={`${TD} text-right font-mono`}>{row.ready}</td>
                      <td className={`${TD} text-right font-mono`}>{row.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="keep-together max-w-2xl">
          <SignatureReadinessPanel figure={summary.signatures} />
        </div>

        <div className="keep-together flex flex-col gap-3">
          <h3 className="font-semibold">All assets by quantum status</h3>
          <StatusBar counts={counts} scale={Math.max(1, scan.findings.length)} label="All assets" />
          <StatusCountList counts={counts} />
        </div>

        <div className="keep-together flex flex-col gap-3">
          <h3 className="font-semibold">All assets against the ISM</h3>
          <PolicyCountList counts={policyCounts(scan.findings)} />
        </div>

        <div className="keep-together flex flex-col gap-3">
          <h3 className="font-semibold">Key exchange your callers used</h3>
          {exchange.total === 0 ? (
            <p className="text-sm text-muted">
              No CloudTrail events with TLS details were read in this scan.
            </p>
          ) : (
            <>
              <p className="max-w-2xl text-sm">
                From CloudTrail management events with TLS details. Of {exchange.total} calls to
                AWS APIs, {exchange.byClass.post_quantum} negotiated post-quantum or hybrid key
                exchange, {exchange.byClass.classical} classical, and{" "}
                {exchange.byClass.not_logged} were not logged by the service.
                {exchange.byClass.pre_standard > 0 &&
                  ` ${exchange.byClass.pre_standard} used Kyber, the pre-standard draft of ML-KEM, which is not an approved algorithm.`}
              </p>
              <table className="text-sm">
                <thead>
                  <tr>
                    {["Calls", "AWS service", "Key exchange", "Kind", "TLS", "Client"].map((h) => (
                      <th key={h} scope="col" className={TH}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {exchange.top.map((row) => (
                    <tr key={[row.eventSource, row.keyExchange, row.tlsVersion, row.userAgentFamily].join("|")}>
                      <td className={`${TD} font-mono`}>{row.count}</td>
                      <td className={`${TD} font-mono`}>{row.eventSource}</td>
                      <td className={`${TD} font-mono`}>{row.keyExchange ?? "not logged"}</td>
                      <td className={TD}>{KEY_EXCHANGE_LABEL[row.keyExchangeClass]}</td>
                      <td className={`${TD} font-mono`}>{row.tlsVersion}</td>
                      <td className={TD}>{row.userAgentFamily}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </Section>

      <Section id="actions">
        {actions.length === 0 ? (
          <p>Nothing in this scan needs work at priority 1 to 3.</p>
        ) : (
          <LongTable columns={ACTION_COLUMNS} className="text-sm">
              {actions.map((action) => (
                <tr key={`${action.priority}|${action.action}`}>
                  <td className={TD}><PriorityBadge priority={action.priority} /></td>
                  <td className={TD}>{action.action}</td>
                  <td className={`${TD} text-right font-mono`}>{action.count}</td>
                  <td className={TD}>{action.services.map((s) => SERVICE_LABELS[s]).join(", ")}</td>
                </tr>
              ))}
          </LongTable>
        )}
      </Section>

      <Section id="findings">
        <p className="keep-with-next max-w-2xl text-sm">
          Every asset that needs work, at priority 1 to 3. Assets at priority 4 are in the
          appendix.
        </p>
        {groups.length === 0 && <p>No asset in this scan needs work.</p>}
        {groups.map((group) => (
          <div key={group.service} className="flex flex-col gap-2 print:block">
            <h3 id={`findings-${group.service}`} className="font-semibold print:sr-only">
              {SERVICE_LABELS[group.service]}{" "}
              <span className="font-normal text-muted">({group.findings.length})</span>
            </h3>
            <LongTable
              aria-labelledby={`findings-${group.service}`}
              columns={FINDING_COLUMNS}
              className="table-fixed text-sm"
              title={
                <>
                  {SERVICE_LABELS[group.service]}{" "}
                  <span className="font-normal text-muted">({group.findings.length})</span>
                </>
              }
            >
                {group.findings.map(({ finding, assessment }) => (
                  <tr key={finding.findingId}>
                    <td className={TD}><PriorityBadge priority={assessment.priority} /></td>
                    <td className={TD}>
                      <span className="font-mono text-xs wrap-anywhere">
                        <Breakable text={finding.resourceName} />
                      </span>
                      <br />
                      <span className="text-xs text-muted">
                        {regionName(finding.region)}
                        {finding.exposure === "internet" && ", internet-facing"}
                      </span>
                    </td>
                    <td className={TD}>
                      <AlgorithmChip name={assetName(finding)} status={assessment.quantumStatus} wrap />
                      <br />
                      <span className="text-xs">
                        {STATUS_DISPLAY[assessment.quantumStatus].label}
                        {CLASSICAL[assessment.classicalStatus] &&
                          `. ${CLASSICAL[assessment.classicalStatus]}`}
                        <br />
                        <PolicyStatusLabel status={assessment.policyStatus} />
                      </span>
                    </td>
                    <td className={TD}>
                      {assessment.recommendedAction}
                      <br />
                      <span className="text-xs text-muted">{assessment.rationale}</span>
                    </td>
                  </tr>
                ))}
            </LongTable>
          </div>
        ))}
      </Section>

      <Section id="coverage">
        <div className="flex max-w-2xl flex-col gap-3">
          <p>
            Anything listed here was not read, so it is missing from the figures in this report.
          </p>
          {gaps.length === 0 && summary.resourcesNotRead === 0 ? (
            <p>Every service in every scanned region was read.</p>
          ) : (
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {gaps.map((gap) => (
                <li key={`${gap.region}|${gap.service}`}>
                  {SERVICE_LABELS[gap.service as ServiceId] ?? gap.service} in{" "}
                  <span className="font-mono">{regionName(gap.region)}</span>:{" "}
                  {GAP_REASONS[gap.reason].toLowerCase()}
                </li>
              ))}
              {summary.resourcesNotRead > 0 && (
                <li>
                  {summary.resourcesNotRead} individual{" "}
                  {summary.resourcesNotRead === 1 ? "resource" : "resources"} could not be read.
                </li>
              )}
            </ul>
          )}
          {scan.cloudTrail.truncatedRegions.length > 0 && (
            <p>
              CloudTrail reading stopped at 5,000 events in{" "}
              {scan.cloudTrail.truncatedRegions.join(", ")}, so the key exchange figures are a
              sample.
            </p>
          )}
          <h3 className="mt-2 font-semibold">What this scan cannot see</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>
              It reads configuration, not traffic. An endpoint counted as ready only uses
              post-quantum key exchange with clients that support it.
            </li>
            <li>
              It covers the AWS services listed under Method. Cryptography inside applications,
              on EC2 instances and containers, and in third-party products is not seen.
            </li>
            <li>It covers one AWS account and only the regions enabled in it.</li>
            <li>It never reads key material, secrets or stored data.</li>
          </ul>
        </div>
      </Section>

      <Section id="method">
        <div className="flex max-w-2xl flex-col gap-3">
          <p>
            The scan used a read-only role in the account, limited to list, describe, get and
            lookup operations. It cannot create, change or delete anything. Results were held in
            the browser of the person who ran the scan and were not stored by the tool.
          </p>
          <p>
            Regions scanned:{" "}
            <span className="font-mono">{regions.length > 0 ? regions.join(", ") : "none"}</span>.
            Services: {SCAN_SERVICES.map((s) => s.label).join(", ")}.
          </p>
          <p>
            Each asset was assessed against a rules file that sets its quantum status, flags
            settings that are weak or broken today, and assigns a priority. {ism}
          </p>
        </div>
        <table className="keep-together max-w-2xl text-sm">
          <thead>
            <tr>
              <th scope="col" className={`${TH} w-40`}>Priority</th>
              <th scope="col" className={TH}>Meaning</th>
            </tr>
          </thead>
          <tbody>
            {([1, 2, 3, 4] as const).map((priority) => (
              <tr key={priority}>
                <td className={TD}>
                  {priority}, {PRIORITY_LABELS[priority].toLowerCase()}
                </td>
                <td className={TD}>{PRIORITY_MEANING[priority]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="appendix">
        <p className="text-sm">
          Every asset the scan recorded ({inventory.length}), most urgent first. The same
          inventory is available as a CycloneDX CBOM and an Excel workbook.
        </p>
        <LongTable columns={INVENTORY_COLUMNS} className="table-fixed text-xs">
            {inventory.map(({ finding, assessment }) => (
              <tr key={finding.findingId}>
                <td className={`${TD} font-mono`}>{assessment.priority}</td>
                <td className={TD}>
                  {SERVICE_LABELS[finding.service as ServiceId] ?? finding.service}
                  <br />
                  <span className="text-muted">{regionName(finding.region)}</span>
                </td>
                <td className={TD}>
                  {finding.resourceName}
                  <br />
                  <span className="font-mono wrap-anywhere text-muted">
                    <Breakable text={finding.resourceArn} />
                  </span>
                </td>
                <td className={`${TD} font-mono wrap-anywhere`}>{assetName(finding)}</td>
                <td className={TD}>
                  <span aria-hidden="true">{STATUS_DISPLAY[assessment.quantumStatus].glyph} </span>
                  {STATUS_DISPLAY[assessment.quantumStatus].label}
                  <br />
                  <span className="text-muted">
                    {POLICY_STATUS_DISPLAY[assessment.policyStatus].label}
                  </span>
                </td>
              </tr>
            ))}
        </LongTable>
      </Section>
    </article>
  );
}
