import type { Assessment, Finding } from "@/lib/models";
import type { RulesMeta } from "@/lib/rules/engine";
import type { CloudTrailRow, GapReason, ScanEvent } from "@/lib/scan/events";
import { servicesFor, type ServiceId } from "@/lib/scan/services";

/** Scan results as held in the browser tab. Nothing here is ever sent back to the server. */

export type Cell =
  | { status: "pending" }
  | { status: "running" }
  | { status: "done"; count: number; skipped: number }
  | { status: "gap"; reason: GapReason };

/** A finding with the assessment the rules engine gave it. */
export interface AssessedFinding {
  finding: Finding;
  assessment: Assessment;
}

export type ScanPhase = "idle" | "running" | "done" | "stopped";

export interface ScanState {
  phase: ScanPhase;
  accountId: string | null;
  mode: "live" | "mock" | null;
  /** Regions in this scan, including the "global" pseudo-region. */
  regions: string[];
  cells: Record<string, Cell>;
  findings: AssessedFinding[];
  /** The rules file the findings were assessed against. */
  rules: RulesMeta | null;
  startedAt: string | null;
  cloudTrail: {
    rows: CloudTrailRow[];
    eventsRead: number;
    eventsWithTls: number;
    truncatedRegions: string[];
  };
  regionsFinished: string[];
}

export type ScanAction =
  | {
      type: "begin";
      accountId: string;
      mode: "live" | "mock";
      regions: string[];
      rules?: RulesMeta | null;
      startedAt?: string;
    }
  | { type: "event"; event: ScanEvent }
  /** The request for a region failed or its stream ended early. */
  | { type: "regionFailed"; region: string; reason: GapReason }
  | { type: "finish"; stopped: boolean }
  | { type: "reset" };

export const cellKey = (region: string, service: ServiceId) => `${region}|${service}`;

export const initialScanState: ScanState = {
  phase: "idle",
  accountId: null,
  mode: null,
  regions: [],
  cells: {},
  findings: [],
  rules: null,
  startedAt: null,
  cloudTrail: { rows: [], eventsRead: 0, eventsWithTls: 0, truncatedRegions: [] },
  regionsFinished: [],
};

const settled = (cell: Cell | undefined) => cell?.status === "done" || cell?.status === "gap";

/** Marks every unfinished service in a region as a gap. */
function closeRegion(state: ScanState, region: string, reason: GapReason): ScanState {
  const cells = { ...state.cells };
  for (const service of servicesFor(region)) {
    const key = cellKey(region, service.id);
    if (!settled(cells[key])) cells[key] = { status: "gap", reason };
  }
  return {
    ...state,
    cells,
    regionsFinished: state.regionsFinished.includes(region)
      ? state.regionsFinished
      : [...state.regionsFinished, region],
  };
}

export function scanReducer(state: ScanState, action: ScanAction): ScanState {
  switch (action.type) {
    case "reset":
      return initialScanState;

    case "begin": {
      const cells: Record<string, Cell> = {};
      for (const region of action.regions) {
        for (const service of servicesFor(region)) {
          cells[cellKey(region, service.id)] = { status: "pending" };
        }
      }
      return {
        ...initialScanState,
        phase: "running",
        accountId: action.accountId,
        mode: action.mode,
        regions: action.regions,
        rules: action.rules ?? null,
        startedAt: action.startedAt ?? null,
        cells,
      };
    }

    case "regionFailed":
      return closeRegion(state, action.region, action.reason);

    case "finish": {
      let next = state;
      for (const region of state.regions) {
        if (!next.regionsFinished.includes(region)) next = closeRegion(next, region, "error");
      }
      return { ...next, phase: action.stopped ? "stopped" : "done" };
    }

    case "event": {
      const event = action.event;
      switch (event.type) {
        case "finding":
          return {
            ...state,
            findings: [
              ...state.findings,
              { finding: event.finding, assessment: event.assessment },
            ],
          };
        case "service": {
          const cell: Cell =
            event.status === "started"
              ? { status: "running" }
              : event.status === "done"
                ? { status: "done", count: event.count, skipped: event.skipped }
                : { status: "gap", reason: event.reason };
          return {
            ...state,
            cells: { ...state.cells, [cellKey(event.region, event.service)]: cell },
          };
        }
        case "cloudtrail":
          return {
            ...state,
            cloudTrail: {
              rows: [...state.cloudTrail.rows, ...event.rows],
              eventsRead: state.cloudTrail.eventsRead + event.eventsRead,
              eventsWithTls: state.cloudTrail.eventsWithTls + event.eventsWithTls,
              truncatedRegions: event.truncated
                ? [...state.cloudTrail.truncatedRegions, event.region]
                : state.cloudTrail.truncatedRegions,
            },
          };
        case "end":
          // Anything the server did not report on is a gap, not a silent success.
          return closeRegion(state, event.region, "error");
      }
    }
  }
}

export interface ScanGap {
  region: string;
  service: ServiceId;
  reason: GapReason;
}

export function scanGaps(state: ScanState): ScanGap[] {
  const gaps: ScanGap[] = [];
  for (const region of state.regions) {
    for (const service of servicesFor(region)) {
      const cell = state.cells[cellKey(region, service.id)];
      if (cell?.status === "gap") gaps.push({ region, service: service.id, reason: cell.reason });
    }
  }
  return gaps;
}

/** Resources that were listed but could not be read individually. */
export function skippedResources(state: ScanState): number {
  return Object.values(state.cells).reduce(
    (total, cell) => total + (cell.status === "done" ? cell.skipped : 0),
    0,
  );
}
