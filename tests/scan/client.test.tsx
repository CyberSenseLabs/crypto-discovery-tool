import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ScanGrid } from "@/components/scan-grid";
import { ScanStartError, readNdjson, runScan } from "@/lib/scan/client";
import type { ScanEvent } from "@/lib/scan/events";
import {
  cellKey,
  initialScanState,
  scanGaps,
  scanReducer,
  skippedResources,
  type ScanAction,
  type ScanState,
} from "@/lib/scan/state";

const encoder = new TextEncoder();
function body(chunks: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

const line = (event: ScanEvent) => `${JSON.stringify(event)}\n`;
const finding = (region: string, id: string) =>
  ({ type: "finding", finding: { findingId: id, region, service: "kms" } }) as unknown as ScanEvent;

function regionStream(region: string, options: { end?: boolean } = {}) {
  const lines =
    region === "global"
      ? [
          line({ type: "service", region, service: "s3", status: "started" }),
          line({ type: "service", region, service: "s3", status: "done", count: 0, skipped: 2 }),
          line({ type: "service", region, service: "cloudfront", status: "gap", reason: "access_denied" }),
        ]
      : [
          line({ type: "service", region, service: "kms", status: "started" }),
          line(finding(region, `${region}-1`)),
          line({ type: "service", region, service: "kms", status: "done", count: 1, skipped: 0 }),
          line({
            type: "cloudtrail",
            region,
            rows: [],
            eventsRead: 10,
            eventsWithTls: 4,
            truncated: region === "us-east-1",
          }),
        ];
  if (options.end !== false) lines.push(line({ type: "end", region, apiCalls: 3 }));
  return lines.join("");
}

function reduce(actions: ScanAction[]): ScanState {
  return actions.reduce(scanReducer, initialScanState);
}

describe("readNdjson", () => {
  test("handles lines split across chunks and a missing final newline", async () => {
    const text = line(finding("r", "1")) + JSON.stringify(finding("r", "2"));
    const events: ScanEvent[] = [];
    await readNdjson(body([text.slice(0, 7), text.slice(7, 60), text.slice(60)]), (e) => events.push(e));
    expect(events).toHaveLength(2);
  });
});

describe("runScan", () => {
  function fakeFetch(overrides: Record<string, () => Response> = {}) {
    return vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (url === "/api/scan/start") {
        return Response.json({ permit: "p", accountId: "123456789012" });
      }
      const { region, permit, cloudTrailDays } = JSON.parse(String(init?.body));
      expect(permit).toBe("p");
      expect(cloudTrailDays).toBe(30);
      return overrides[region]?.() ?? new Response(body([regionStream(region)]));
    }) as unknown as typeof fetch;
  }

  async function run(fetchImpl: typeof fetch) {
    const actions: ScanAction[] = [];
    await runScan({
      regions: ["ap-southeast-2", "us-east-1"],
      cloudTrailDays: 30,
      mode: "mock",
      dispatch: (a) => actions.push(a),
      signal: new AbortController().signal,
      fetchImpl,
    });
    return reduce(actions);
  }

  test("scans the account-wide services and each region, then finishes", async () => {
    const fetchImpl = fakeFetch();
    const state = await run(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(state.phase).toBe("done");
    expect(state.regions).toEqual(["global", "ap-southeast-2", "us-east-1"]);
    expect(state.findings).toHaveLength(2);
    expect(state.cloudTrail).toMatchObject({ eventsRead: 20, eventsWithTls: 8, truncatedRegions: ["us-east-1"] });
    expect(state.cells[cellKey("us-east-1", "kms")]).toEqual({ status: "done", count: 1, skipped: 0 });
    expect(skippedResources(state)).toBe(2);
    // Services the server never reported on are gaps, not silent successes.
    expect(state.cells[cellKey("us-east-1", "rds")]).toEqual({ status: "gap", reason: "error" });
    expect(scanGaps(state)).toContainEqual({ region: "global", service: "cloudfront", reason: "access_denied" });
  });

  test("a failed region becomes gaps and the other regions still complete", async () => {
    const state = await run(
      fakeFetch({ "us-east-1": () => Response.json({ error: "assume_role_failed" }, { status: 403 }) }),
    );
    expect(state.phase).toBe("done");
    expect(state.cells[cellKey("us-east-1", "kms")]).toEqual({ status: "gap", reason: "access_denied" });
    expect(state.cells[cellKey("ap-southeast-2", "kms")]).toMatchObject({ status: "done" });
  });

  test("a stream that ends early leaves gaps for what was not finished", async () => {
    const state = await run(
      fakeFetch({
        "us-east-1": () =>
          new Response(body([line({ type: "service", region: "us-east-1", service: "kms", status: "started" })])),
      }),
    );
    expect(state.cells[cellKey("us-east-1", "kms")]).toEqual({ status: "gap", reason: "error" });
    expect(state.regionsFinished).toContain("us-east-1");
  });

  test("reports why a scan could not start", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ error: "daily_cap_reached" }, { status: 429 }),
    ) as unknown as typeof fetch;
    await expect(run(fetchImpl)).rejects.toEqual(new ScanStartError("daily_cap_reached"));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("ScanGrid", () => {
  test("shows counts and names gaps in words, not colour alone", () => {
    const state = reduce([
      { type: "begin", accountId: "123456789012", mode: "mock", regions: ["global", "ap-southeast-2"] },
      { type: "event", event: { type: "service", region: "ap-southeast-2", service: "kms", status: "done", count: 5, skipped: 0 } },
      { type: "event", event: { type: "service", region: "ap-southeast-2", service: "transfer", status: "gap", reason: "access_denied" } },
      { type: "event", event: { type: "service", region: "ap-southeast-2", service: "acm", status: "started" } },
    ]);
    render(<ScanGrid state={state} />);

    expect(screen.getByRole("rowheader", { name: "ap-southeast-2" })).toBeDefined();
    expect(screen.getByRole("cell", { name: "5" })).toBeDefined();
    expect(screen.getByText("Not read: access denied")).toBeDefined();
    expect(screen.getByText("Reading")).toBeDefined();
    expect(screen.getAllByText("Waiting").length).toBeGreaterThan(5);
    expect(screen.queryByRole("rowheader", { name: "global" })).toBeNull();
  });
});
