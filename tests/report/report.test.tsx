import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Report } from "@/components/report/report";
import { ReportView } from "@/components/report/report-view";
import {
  ISM_SOURCE,
  cleanMarking,
  findingsNeedingWork,
  formatReportDate,
  reportSummary,
  summarySentences,
} from "@/lib/report";
import { dispatchScan } from "@/lib/scan/store";
import { initialScanState, type ScanState } from "@/lib/scan/state";
import { TOOL_VERSION } from "@/lib/version";
import { fixtureScanState } from "../helpers/fixture-scan";

let scan: ScanState;
beforeAll(async () => {
  scan = await fixtureScanState();
});

describe("report helpers", () => {
  test("summary counts come from the scan", () => {
    const summary = reportSummary(scan);
    expect(summary.assets).toBe(scan.findings.length);
    expect(summary.readiness).toMatchObject({ percent: 22, ready: 2, total: 9 });
    expect(summary.quantumVulnerable).toBe(
      scan.findings.filter((f) => f.assessment.quantumStatus === "vulnerable").length,
    );
    expect(summary.brokenToday).toBeGreaterThan(0);
    expect(Object.values(summary.byPriority).reduce((a, b) => a + b)).toBe(scan.findings.length);
    expect(summary).toMatchObject({ servicesNotRead: 1, resourcesNotRead: 1 });
  });

  test("summary sentences state readiness, priorities and incomplete coverage", () => {
    const sentences = summarySentences(reportSummary(scan));
    expect(sentences[0]).toBe("2 of 9 in-transit endpoints (22%) are post-quantum ready: they offer post-quantum key exchange and accept nothing older than TLS 1.3.");
    expect(sentences[1]).toBe("3 API Gateway endpoints are counted separately, because AWS offers no setting that would make them ready. 1 of 3 offers post-quantum key exchange, the best available today.");
    expect(sentences[2]).toMatch(/^1 of \d+ customer-managed signing keys and certificates use ML-DSA-65 or ML-DSA-87 \(\d+%\)\.$/);
    expect(sentences.join(" ")).toMatch(/priority 1 \(fix first\)/);
    expect(sentences.at(-1)).toMatch(/^Coverage is incomplete: 1 service and 1 individual resource/);
  });

  test("an empty scan gets honest sentences", () => {
    const sentences = summarySentences(reportSummary({ ...initialScanState, phase: "done" }));
    expect(sentences).toEqual([
      "No in-transit endpoints were found. There is no readiness figure.",
      "The scan recorded 0 cryptographic assets, of which 0 rely on algorithms a future quantum computer could break.",
      "Nothing in this scan needs work at priority 1 to 3.",
    ]);
  });

  test("findings needing work leave out priority 4 and keep scan order", () => {
    const groups = findingsNeedingWork(scan.findings);
    const all = groups.flatMap((g) => g.findings);
    expect(all).toHaveLength(scan.findings.filter((f) => f.assessment.priority < 4).length);
    expect(all.every((f) => f.assessment.priority < 4)).toBe(true);
    expect(groups.map((g) => g.service)).not.toContain("s3");
    for (const group of groups) {
      const priorities = group.findings.map((f) => f.assessment.priority);
      expect(priorities).toEqual([...priorities].sort());
    }
  });

  test("a marking is reduced to plain characters", () => {
    expect(cleanMarking("  OFFICIAL:  Sensitive ")).toBe("OFFICIAL: Sensitive");
    expect(cleanMarking(`PROTECTED"; } body { display: none } /* \\ */ <script>`)).toBe(
      "PROTECTED body display: none / / script",
    );
    expect(cleanMarking("x".repeat(200))).toHaveLength(80);
    expect(cleanMarking("\n\t")).toBe("");
  });

  test("dates", () => {
    expect(formatReportDate(null)).toBe("Date not recorded");
    expect(formatReportDate("2026-12-14T12:00:00Z")).toMatch(/1[45] December 2026/);
  });
});

describe("report from the example scan", () => {
  test("has the sections in the order the spec sets", () => {
    render(<Report scan={scan} marking="" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Post-quantum readiness report");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Contents",
      "1. Executive summary",
      "2. Why this matters",
      "3. Readiness at a glance",
      "4. Priority actions",
      "5. Findings by service",
      "6. Coverage and limits",
      "7. Method",
      "8. Appendix: inventory",
    ]);
  });

  test("every contents entry links to its heading", () => {
    const { container } = render(<Report scan={scan} marking="" />);
    const contents = screen.getByRole("navigation", { name: "Contents" });
    const links = within(contents).getAllByRole("link");
    expect(links).toHaveLength(8 + findingsNeedingWork(scan.findings).length);
    for (const link of links) {
      const heading = container.querySelector(link.getAttribute("href")!);
      expect(heading?.tagName).toMatch(/^H[23]$/);
      expect(heading?.textContent).toBe(link.textContent);
    }
  });

  test("the rules note and the ASD sources are footnotes, each with a mark in the text", () => {
    render(<Report scan={scan} marking="" />);
    const summary = screen.getByRole("region", { name: "1. Executive summary" });
    const why = screen.getByRole("region", { name: "2. Why this matters" });
    const rules = within(summary).getByRole("note", { name: "Footnote 1" });
    const source = within(why).getByRole("note", { name: "Footnote 2" });
    expect(rules.textContent).toMatch(/^1 Rules version 0\.1\.0\. .*provisional\.$/);
    expect(source.textContent).toMatch(/^2 Source: ASD Information Security Manual/);
    expect(within(summary).getByRole("link", { name: "Footnote 1" }).getAttribute("href")).toBe(`#${rules.id}`);
    for (const mark of within(why).getAllByRole("link", { name: "Footnote 2" })) {
      expect(mark.getAttribute("href")).toBe(`#${source.id}`);
    }
  });

  test("the cover shows account, date, tool version and data source", () => {
    render(<Report scan={scan} marking="" />);
    const cover = screen.getByRole("region", { name: "Post-quantum readiness report" });
    expect(within(cover).getByText("123456789012")).toBeDefined();
    expect(within(cover).getByText(formatReportDate(scan.startedAt))).toBeDefined();
    expect(within(cover).getByText(new RegExp(`${TOOL_VERSION}$`))).toBeDefined();
    expect(within(cover).getByText("No marking set")).toBeDefined();
    expect(within(cover).getByText("Demonstration data, not a real account")).toBeDefined();
  });

  test("the marking is on the cover and in the page margins", () => {
    const { container } = render(<Report scan={scan} marking="OFFICIAL: Sensitive" />);
    expect(screen.getAllByText("OFFICIAL: Sensitive").length).toBeGreaterThanOrEqual(2);
    const style = container.querySelector("style")!.textContent!;
    expect(style).toContain('@top-center { content: "OFFICIAL: Sensitive"');
    expect(style).toContain('@bottom-center { content: "OFFICIAL: Sensitive"');
  });

  test("no marking means no margin rule", () => {
    const { container } = render(<Report scan={scan} marking="" />);
    expect(container.querySelector("style")).toBeNull();
  });

  test("explains the 2030 deadline with a link whose address is also printed", () => {
    render(<Report scan={scan} marking="" />);
    const why = screen.getByRole("region", { name: "2. Why this matters" });
    expect(why.textContent).toMatch(/will not be approved\s+beyond 2030/);
    expect(why.textContent).toMatch(/ML-KEM-768 and ML-DSA-65 are\s+approved only until 2030/);
    expect(why.textContent).toMatch(/plan by the end\s+of 2026/);
    expect(why.textContent).toMatch(/started the transition by the end of 2028/);
    expect(why.textContent).toMatch(/complete it by the end\s+of 2030/);
    const link = within(why).getByRole("link", { name: ISM_SOURCE.title });
    expect(link.getAttribute("href")).toBe(ISM_SOURCE.url);
    expect(within(why).getByText(`(${ISM_SOURCE.url})`)).toBeDefined();
    expect(why.textContent).toContain(ISM_SOURCE.readOn);
  });

  test("shows readiness with its definition and the per-service split", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "3. Readiness at a glance" });
    expect(
      within(section).getByRole("img", { name: /^22% ready: 2 of 9 in-transit endpoints are post-quantum ready/ }),
    ).toBeDefined();
    expect(section.textContent).toMatch(/rounded down, so 100% means\s+every endpoint/);
    expect(section.textContent).toMatch(/accept nothing older than TLS\s+1\.3/);
    expect(section.textContent).toMatch(/covers key exchange only/);
    expect(section.textContent).toMatch(/3 API Gateway endpoints are counted separately/);
    expect(within(section).getByRole("heading", { name: "Signatures and certificates" })).toBeDefined();
    expect(section.textContent).toMatch(/not counted, because AWS chooses the algorithm/);
    expect(section.textContent).toMatch(/also accept TLS 1\.2 or earlier/);
    const cloudfront = within(section).getByText("CloudFront").closest("tr")!;
    expect(within(cloudfront).getAllByRole("cell").map((c) => c.textContent)).toEqual(["CloudFront", "1", "2"]);
    expect(within(section).getByText("X25519MLKEM768")).toBeDefined();
  });

  test("shows each asset's ISM status, with the totals", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "3. Readiness at a glance" });
    expect(within(section).getByRole("heading", { name: "All assets against the ISM" })).toBeDefined();
    const findings = screen.getByRole("region", { name: "5. Findings by service" });
    expect(within(findings).getAllByText("ISM-approved until 2030").length).toBeGreaterThan(0);
    const appendix = screen.getByRole("region", { name: "8. Appendix: inventory" });
    expect(within(appendix).getAllByText("Meets the ISM 2030 target").length).toBeGreaterThan(0);
  });

  test("lists every priority action, not only the first five", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "4. Priority actions" });
    const rows = within(section).getAllByRole("row").length - 1;
    const distinct = new Set(
      scan.findings
        .filter((f) => f.assessment.priority < 4)
        .map((f) => `${f.assessment.priority}|${f.assessment.recommendedAction}`),
    );
    expect(rows).toBe(distinct.size);
    expect(rows).toBeGreaterThan(5);
  });

  test("findings by service shows each asset needing work with the reason", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "5. Findings by service" });
    const needingWork = scan.findings.filter((f) => f.assessment.priority < 4);
    const rows = within(section).getAllByRole("row").filter((r) => within(r).queryAllByRole("cell").length > 0);
    expect(rows).toHaveLength(needingWork.length);
    const classic = within(section).getByText("legacy-classic:443").closest("tr")!;
    expect(classic.textContent).toContain("Broken or deprecated today");
    expect(classic.textContent).toContain("internet-facing");
    expect(classic.textContent).toContain("Migrate to an Application or Network Load Balancer");
  });

  test("coverage lists what was not read and what the scan cannot see", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "6. Coverage and limits" });
    expect(section.textContent).toMatch(/Transfer Family in us-east-1: access denied/);
    expect(section.textContent).toContain("1 individual resource could not be read.");
    expect(section.textContent).toContain("It never reads key material, secrets or stored data.");
  });

  test("method prints the rules version and that the ISM check has not been done", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "7. Method" });
    expect(section.textContent).toContain("Rules version 0.1.0.");
    expect(section.textContent).toMatch(/have not yet been checked against the ASD/);
    expect(section.textContent).toContain("ap-southeast-2, us-east-1");
  });

  test("method prints the ISM version once the rules are verified", () => {
    const verified = {
      ...scan,
      rules: { ...scan.rules!, ismVersion: "ISM December 2026", ismCheckedOn: "2026-12-20" },
    };
    render(<Report scan={verified} marking="" />);
    const section = screen.getByRole("region", { name: "7. Method" });
    expect(section.textContent).toContain(
      "Rules version 0.1.0, checked against ISM December 2026 on 2026-12-20.",
    );
    expect(section.textContent).not.toMatch(/provisional/);
  });

  test("the appendix lists every asset with its ARN", () => {
    render(<Report scan={scan} marking="" />);
    const section = screen.getByRole("region", { name: "8. Appendix: inventory" });
    expect(within(section).getAllByRole("row")).toHaveLength(scan.findings.length + 1);
    for (const { finding } of scan.findings) {
      expect(within(section).getAllByText(finding.resourceArn).length).toBeGreaterThan(0);
    }
  });

  test("never shows secret material", () => {
    const { container } = render(<Report scan={scan} marking="" />);
    expect(container.textContent).not.toContain("fixture-psk-must-never-appear");
  });

  test("a stopped scan is marked partial and an empty scan still renders", () => {
    render(<Report scan={{ ...scan, phase: "stopped" }} marking="" />);
    expect(screen.getByText("Stopped early, so this report is partial")).toBeDefined();
    render(<Report scan={{ ...initialScanState, phase: "done" }} marking="" />);
    expect(screen.getByText("No asset in this scan needs work.")).toBeDefined();
  });
});

describe("report view", () => {
  test("without results it points to the scan screen", () => {
    dispatchScan({ type: "reset" });
    render(<ReportView />);
    expect(screen.getByText(/There are no results in this tab/)).toBeDefined();
    expect(screen.getByRole("link", { name: "Set up a scan" }).getAttribute("href")).toBe("/scan");
  });

  test("prints, takes a marking and names the PDF after the account", () => {
    dispatchScan({ type: "reset" });
    dispatchScan({ type: "begin", accountId: "123456789012", mode: "mock", regions: ["global"], startedAt: "2026-12-14T01:00:00.000Z" });
    dispatchScan({ type: "finish", stopped: false });
    const print = vi.spyOn(window, "print").mockImplementation(() => {});

    const { unmount } = render(<ReportView />);
    expect(document.title).toBe("123456789012_pqc-readiness_20261214");

    fireEvent.change(screen.getByLabelText("Classification marking"), {
      target: { value: 'OFFICIAL"; }' },
    });
    expect(screen.getAllByText("OFFICIAL").length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(print).toHaveBeenCalledOnce();

    unmount();
    expect(document.title).not.toContain("pqc-readiness");
    dispatchScan({ type: "reset" });
  });
});

describe("print stylesheet", () => {
  const css = readFileSync("app/globals.css", "utf8");

  test("is A4 with page numbers, and rows never split", () => {
    expect(css).toMatch(/@page\s*{\s*size: A4;/);
    expect(css).toContain('content: "Page " counter(page) " of " counter(pages);');
    expect(css).toMatch(/\.report tr,[^}]*break-inside: avoid;/);
    expect(css).toMatch(/\.report thead\s*{\s*display: table-header-group;/);
  });

  test("a footnote moves with the block before it, and only the cover skips the page break", () => {
    expect(css).toMatch(/\.has-footnote > \.report-flow > :last-child\s*{[^}]*break-inside: avoid;/);
    expect(css).toMatch(/\.report-section\.report-cover\s*{[^}]*break-before: auto;/);
  });

  test("every long table gives Safari as many column widths as it has columns", () => {
    const { container } = render(<Report scan={scan} marking="" />);
    const tables = container.querySelectorAll<HTMLTableElement>("table.long-table");
    expect(tables.length).toBe(2 + findingsNeedingWork(scan.findings).length);
    for (const table of tables) {
      const widths = table.style.getPropertyValue("--columns").split(" ");
      expect(widths).toHaveLength(table.querySelectorAll("th[scope='col']").length);
    }
    expect(css).toMatch(/@supports \(font: -apple-system-body\)/);
  });

  test("the report has its own light theme", () => {
    expect(css).toMatch(/\.report\s*{\s*color-scheme: light;/);
  });
});

describe("report cover and overview", () => {
  test("the cover carries the Lattice mark beside the name", () => {
    const { container } = render(<Report scan={scan} marking="" />);
    const cover = container.querySelector("section[aria-labelledby='report-title']")!;
    const name = within(cover as HTMLElement).getByText("Lattice");
    expect(name.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  test("the executive summary opens with an overview figure that matches the scan", () => {
    render(<Report scan={scan} marking="" />);
    const summary = reportSummary(scan);
    const figure = screen.getByRole("figure", { name: /Overview of the scan/ });
    expect(within(figure).getByText("22%")).toBeTruthy();
    expect(
      within(figure).getByRole("img", {
        name: "2 of 9 endpoints are post-quantum ready",
      }),
    ).toBeTruthy();
    expect(within(figure).getByText("3 more counted separately")).toBeTruthy();
    for (const priority of [1, 2, 3, 4] as const) {
      const row = within(figure).getByText(`P${priority}`).closest("div")!;
      expect(row.lastElementChild?.textContent).toBe(String(summary.byPriority[priority]));
    }
    expect(within(figure).getByText(`(${scan.findings.length} in total)`)).toBeTruthy();
    expect(within(figure).getByRole("img", { name: /^Overview of all assets: / })).toBeTruthy();
  });

  test("an empty scan gets an overview without a readiness figure", () => {
    render(<Report scan={{ ...initialScanState, phase: "done" }} marking="" />);
    const figure = screen.getByRole("figure", { name: /Overview of the scan/ });
    expect(within(figure).getByText("No in-transit endpoints were found.")).toBeTruthy();
  });
});
