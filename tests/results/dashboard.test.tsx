import { beforeAll, describe, expect, test } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Dashboard } from "@/components/results/dashboard";
import { dialPoints } from "@/components/results/readiness-dial";
import {
  noReadinessText,
  noReadyOptionSentence,
  notReadyReason,
  readiness,
  signatureReadiness,
} from "@/lib/readiness";
import {
  assetName,
  countsByService,
  keyExchangeSummary,
  priorityActions,
  statusCounts,
} from "@/lib/results";
import { initialScanState, type AssessedFinding, type ScanState } from "@/lib/scan/state";
import { fixtureScanState } from "../helpers/fixture-scan";

let scan: ScanState;
beforeAll(async () => {
  scan = await fixtureScanState();
  // jsdom has no layout, so scrolling is a no-op here.
  Element.prototype.scrollIntoView = () => {};
});

describe("readiness score", () => {
  const byName = (name: string) => scan.findings.find((f) => f.finding.resourceName === name)!;
  /** A copy of a hybrid endpoint from the example scan with some fields changed. */
  const variant = (
    base: AssessedFinding,
    finding: Partial<AssessedFinding["finding"]>,
    assessment: Partial<AssessedFinding["assessment"]> = {},
  ): AssessedFinding => ({
    finding: { ...base.finding, ...finding },
    assessment: { ...base.assessment, ...assessment },
  });

  test("is the share of in-transit endpoints that are post-quantum ready", () => {
    const result = readiness(scan.findings);
    expect(result).toMatchObject({ percent: 22, ready: 2, total: 9 });
    // One distribution is TLS 1.3 only; the other still accepts TLS 1.0.
    expect(result.byService).toContainEqual({ service: "cloudfront", ready: 1, total: 2 });
    expect(result.byService).toContainEqual({ service: "vpn", ready: 0, total: 2 });
    expect(result.notReady).toContainEqual({ reason: "older_tls", count: 1 });
    expect(result.notReady.reduce((sum, row) => sum + row.count, 0)).toBe(7);
  });

  test("a hybrid endpoint that also accepts TLS 1.2 or earlier is not ready", () => {
    const listener = byName("public-web:443");
    expect(listener.assessment.quantumStatus).toBe("hybrid_pq");
    expect(notReadyReason(listener)).toBeNull();
    expect(notReadyReason(variant(listener, { protocolVersion: "TLSv1.2" }))).toBe("older_tls");
    expect(notReadyReason(variant(listener, { protocolVersion: "TLSv1" }))).toBe("older_tls");
    // The lowest version could not be read: not taken on trust.
    expect(notReadyReason(variant(listener, { protocolVersion: null }))).toBe("older_tls");
    expect(notReadyReason(variant(listener, {}, { quantumStatus: "vulnerable" }))).toBe("no_post_quantum");
  });

  test("a CloudFront distribution is ready only on a TLS 1.3-only security policy", () => {
    const distribution = byName("cdn.example.com");
    expect(distribution.finding.parameter).toBe("TLSv1.3_2025");
    expect(notReadyReason(distribution)).toBeNull();
    for (const policy of ["TLSv1.2_2021", "TLSv1.2_2025", "TLSv1"]) {
      const older = variant(distribution, { parameter: policy, protocolVersion: policy.split("_")[0] });
      expect(notReadyReason(older)).toBe("older_tls");
    }
    // A policy name the tool does not know is not counted, whatever version it claims.
    expect(notReadyReason(variant(distribution, { parameter: "TLSv1.3_2099" }))).toBe("older_tls");
  });

  test("a VPN tunnel is ready only when ML-KEM is required on both phases", () => {
    const tunnel = scan.findings.find((f) => f.finding.service === "vpn")!;
    const hybrid = (details: Record<string, unknown>) =>
      variant(tunnel, { details: { ...tunnel.finding.details, ...details } }, { quantumStatus: "hybrid_pq" });

    expect(notReadyReason(tunnel)).toBe("no_post_quantum");
    expect(
      notReadyReason(hybrid({ additionalKeyExchanges: [37], phase1MlKemRequired: true, phase2MlKemRequired: true })),
    ).toBeNull();
    expect(
      notReadyReason(hybrid({ additionalKeyExchanges: [37], phase1MlKemRequired: true, phase2MlKemRequired: false })),
    ).toBe("vpn_not_required");
    expect(notReadyReason(hybrid({ additionalKeyExchanges: [36] }))).toBe("vpn_not_required");
    // ML-KEM-512 is not approved, even when the round is required.
    expect(
      notReadyReason(hybrid({ additionalKeyExchanges: [35, 37], phase1MlKemRequired: true, phase2MlKemRequired: true })),
    ).toBe("ml_kem_512");
  });

  describe("endpoints with no ready setting from AWS", () => {
    const domains = () => scan.findings.filter((f) => f.finding.service === "apigateway");

    test("are counted separately, outside the percentage", () => {
      const result = readiness(scan.findings);
      expect(result.noReadyOption).toEqual({ total: 3, offerPostQuantum: 1, services: ["apigateway"] });
      expect(result.byService.map((row) => row.service)).not.toContain("apigateway");
      expect(noReadyOptionSentence(result)).toBe(
        "3 API Gateway endpoints are counted separately, because AWS offers no setting that would make them ready. 1 of 3 offers post-quantum key exchange, the best available today.",
      );
    });

    test("do not move the percentage", () => {
      const others = scan.findings.filter((f) => f.finding.service !== "apigateway");
      expect(readiness(others).percent).toBe(readiness(scan.findings).percent);
      expect(readiness(others).noReadyOption.total).toBe(0);
      expect(noReadyOptionSentence(readiness(others))).toBeNull();
    });

    test("give no percentage on their own, without claiming nothing was found", () => {
      const only = readiness(domains());
      expect(only).toMatchObject({ percent: null, total: 0, notReady: [] });
      expect(noReadinessText(only)).toBe("No in-transit endpoints could be counted.");
      expect(noReadinessText(readiness([]))).toBe("No in-transit endpoints were found.");
    });

    test("all count again once one of them is ready, so a stale table cannot flatter the figure", () => {
      const hybrid = domains().find((f) => f.assessment.quantumStatus === "hybrid_pq")!;
      const ready = variant(hybrid, { protocolVersion: "TLSv1.3" });
      const result = readiness([...domains().filter((f) => f !== hybrid), ready]);
      expect(result).toMatchObject({ percent: 33, ready: 1, total: 3 });
      expect(result.noReadyOption.total).toBe(0);
    });

    test("do not include Classic Load Balancers, which their owner can replace", () => {
      const classic = scan.findings.filter((f) => f.finding.service === "elb-classic" && f.finding.assetType === "protocol");
      expect(classic.length).toBeGreaterThan(0);
      expect(readiness(classic)).toMatchObject({ percent: 0, noReadyOption: { total: 0 } });
    });
  });

  test("ignores keys, certificates and storage", () => {
    const notEndpoints = scan.findings.filter((f) => f.finding.assetType !== "protocol");
    expect(notEndpoints.length).toBeGreaterThan(10);
    expect(readiness(notEndpoints)).toMatchObject({ percent: null, total: 0 });
  });

  test("rounds down, so 100 means every endpoint", () => {
    const ready = byName("cdn.example.com");
    const classical = scan.findings.find((f) => f.finding.service === "transfer")!;
    const many: AssessedFinding[] = [...Array.from({ length: 199 }, () => ready), classical];
    expect(readiness(many).percent).toBe(99);
    expect(readiness([ready, ready]).percent).toBe(100);
  });

  test("the dial never rounds a partial result to none or all", () => {
    expect(dialPoints(4, 12)).toEqual({ points: 12, lit: 4 });
    expect(dialPoints(1, 1000)).toEqual({ points: 48, lit: 1 });
    expect(dialPoints(999, 1000)).toEqual({ points: 48, lit: 47 });
    expect(dialPoints(0, 1000)).toEqual({ points: 48, lit: 0 });
  });
});

describe("signature readiness", () => {
  const asset = (
    algorithm: string,
    parameter: string,
    over: Partial<AssessedFinding["finding"]> = {},
  ): AssessedFinding => {
    const base = scan.findings.find((f) => f.finding.resourceName === "alias/release-signing-pq")!;
    return { ...base, finding: { ...base.finding, algorithm, parameter, ...over } };
  };

  test("is the share of customer-managed signing keys and certificates on ML-DSA-65 or 87", () => {
    const figure = signatureReadiness(scan.findings);
    const own = scan.findings.filter(
      (f) => f.finding.purpose === "signature" && f.finding.managedBy === "customer",
    );
    const aws = scan.findings.filter(
      (f) => f.finding.purpose === "signature" && f.finding.managedBy === "aws",
    );
    // The example scan has one ML-DSA-65 key among its signing keys and certificates.
    expect(figure).toMatchObject({ ready: 1, total: own.length, awsManaged: aws.length });
    expect(own.length).toBeGreaterThan(3);
    expect(aws.length).toBeGreaterThan(0);
    expect(figure.percent).toBe(Math.floor(100 / own.length));
  });

  test("ML-DSA-44 and classical algorithms do not count; AWS-managed assets are left out", () => {
    const mixed = [
      asset("ML-DSA", "87"),
      asset("ML-DSA", "65", { assetType: "certificate" }),
      asset("ML-DSA", "44"),
      asset("RSA", "4096"),
      asset("ECDSA", "P-384", { assetType: "certificate", managedBy: "aws" }),
      // Not a signature asset at all.
      asset("ML-KEM", "1024", { purpose: "key_exchange" }),
    ];
    expect(signatureReadiness(mixed)).toEqual({ percent: 50, ready: 2, total: 4, awsManaged: 1 });
    expect(signatureReadiness([asset("ML-DSA", "87"), asset("ML-DSA", "87")]).percent).toBe(100);
    expect(signatureReadiness([])).toEqual({ percent: null, ready: 0, total: 0, awsManaged: 0 });
  });

  test("the dashboard shows the figure beside the key exchange headline", () => {
    render(<Dashboard scan={scan} />);
    const figure = signatureReadiness(scan.findings);
    expect(screen.getByRole("heading", { name: "Signatures and certificates" })).toBeDefined();
    expect(
      screen.getByRole("img", {
        name: `1 of ${figure.total} customer-managed signing keys and certificates use ML-DSA-65 or ML-DSA-87`,
      }),
    ).toBeDefined();
    expect(screen.getByText(/AWS-managed certificates? (is|are)/)).toBeDefined();
  });
});

describe("result helpers", () => {
  test("every finding in the example scan is assessed", () => {
    expect(scan.findings.length).toBeGreaterThan(25);
    for (const { assessment } of scan.findings) expect(assessment.ruleId).toBeTruthy();
    const counts = statusCounts(scan.findings);
    expect(Object.values(counts).reduce((a, b) => a + b)).toBe(scan.findings.length);
    expect(counts.vulnerable).toBeGreaterThan(0);
    expect(counts.hybrid_pq).toBe(4);
    expect(counts.pq).toBe(1);
  });

  test("counts per service add up", () => {
    const rows = countsByService(scan.findings);
    expect(rows.reduce((sum, row) => sum + row.total, 0)).toBe(scan.findings.length);
    expect(rows.map((r) => r.service)).not.toContain("cloudtrail");
  });

  test("priority actions lead with priority 1 and leave out informational findings", () => {
    const actions = priorityActions(scan.findings);
    expect(actions[0].priority).toBe(1);
    expect(actions.map((a) => a.priority)).toEqual([...actions.map((a) => a.priority)].sort());
    expect(actions.every((a) => a.priority < 4)).toBe(true);
  });

  test("asset names", () => {
    const base = scan.findings[0].finding;
    expect(assetName({ ...base, algorithm: "RSA", parameter: "2048" })).toBe("RSA 2048");
    expect(assetName({ ...base, algorithm: null, parameter: "TLS_1_2" })).toBe("TLS_1_2");
    expect(assetName({ ...base, algorithm: "none", parameter: null })).toBe("Not encrypted");
    expect(assetName({ ...base, algorithm: null, parameter: null, protocol: null })).toBe("Unknown");
  });

  test("CloudTrail rows are merged across regions and principals", () => {
    const summary = keyExchangeSummary(scan.cloudTrail.rows);
    expect(summary.byClass).toEqual({ post_quantum: 14, pre_standard: 0, classical: 15, not_logged: 4 });
    expect(summary.total).toBe(33);
    expect(summary.top[0]).toMatchObject({ keyExchange: "X25519MLKEM768", count: 14 });
  });
});

describe("dashboard from the example scan", () => {
  test("shows the readiness headline, charts and priority actions", () => {
    render(<Dashboard scan={scan} />);

    expect(
      screen.getByRole("img", {
        name: "22% ready: 2 of 9 in-transit endpoints are post-quantum ready.",
      }),
    ).toBeDefined();
    expect(screen.getByRole("heading", { name: "Priority actions" })).toBeDefined();
    expect(screen.getByRole("img", { name: /^All assets: \d+ quantum-vulnerable/ })).toBeDefined();
    expect(screen.getByRole("img", { name: /^KMS: / })).toBeDefined();
    expect(screen.getByText("X25519MLKEM768")).toBeDefined();
    expect(screen.getByText(/us-east-1/, { selector: "li *" })).toBeDefined();
    expect(screen.getByText(/have not yet been checked against the ASD/)).toBeDefined();
  });

  test("the findings table lists every asset and filters by service, priority and status", () => {
    render(<Dashboard scan={scan} />);
    const total = scan.findings.length;
    const rows = () => within(screen.getAllByRole("table").at(-1)!).getAllByRole("row").length - 1;

    expect(screen.getByText(`${total} of ${total} assets`)).toBeDefined();
    expect(rows()).toBe(total);

    fireEvent.change(screen.getByLabelText("Service"), { target: { value: "kms" } });
    const kms = scan.findings.filter((f) => f.finding.service === "kms").length;
    expect(rows()).toBe(kms);

    fireEvent.change(screen.getByLabelText("Quantum status"), { target: { value: "pq" } });
    expect(rows()).toBe(1);
    expect(screen.getByText("alias/release-signing-pq")).toBeDefined();
    expect(screen.getByText("(Post-quantum)")).toBeDefined();

    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "1" } });
    expect(screen.getByText("No assets match these filters.")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(rows()).toBe(total);
  });

  test("shows where assets stand against the ISM and filters the table by it", () => {
    render(<Dashboard scan={scan} />);
    expect(screen.getByRole("heading", { name: "Assets against the ISM" })).toBeDefined();
    const notApproved = scan.findings.filter((f) => f.assessment.policyStatus === "not_approved").length;
    expect(notApproved).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("ISM status"), { target: { value: "not_approved" } });
    expect(screen.getByText(`${notApproved} of ${scan.findings.length} assets`)).toBeDefined();
    const table = screen.getAllByRole("table").at(-1)!;
    expect(within(table).getAllByText("Not ISM-approved today").length).toBe(notApproved);
  });

  test("a priority action filters the table to that priority", () => {
    render(<Dashboard scan={scan} />);
    const p1 = scan.findings.filter((f) => f.assessment.priority === 1).length;
    fireEvent.click(screen.getAllByRole("button", { name: /show priority 1 in the table/ })[0]);
    expect(screen.getByText(`${p1} of ${scan.findings.length} assets`)).toBeDefined();
  });

  test("renders an empty scan without a readiness figure", () => {
    render(<Dashboard scan={{ ...initialScanState, phase: "done", regions: ["global"] }} />);
    expect(screen.getByRole("img", { name: /No in-transit endpoints were found/ })).toBeDefined();
    expect(screen.getByText("No assets match these filters.")).toBeDefined();
    expect(screen.getByText(/Nothing in this scan needs work/)).toBeDefined();
  });
});
