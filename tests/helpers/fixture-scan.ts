import { createClientProvider } from "@/lib/aws/clients";
import { FIXTURE_REGIONS, fixtureResponder } from "@/lib/aws/fixtures";
import { defaultRules } from "@/lib/rules/load";
import { runRegionScan } from "@/lib/scan/run";
import { GLOBAL_REGION } from "@/lib/scan/services";
import { initialScanState, scanReducer, type ScanState } from "@/lib/scan/state";

/** Runs the whole example scan and returns the state the browser would hold. */
export async function fixtureScanState(): Promise<ScanState> {
  const regions = [GLOBAL_REGION, ...FIXTURE_REGIONS];
  let state = scanReducer(initialScanState, {
    type: "begin",
    accountId: "123456789012",
    mode: "mock",
    regions,
    rules: defaultRules().meta,
    startedAt: "2026-12-14T01:00:00.000Z",
  });
  for (const region of regions) {
    await runRegionScan({
      accountId: "123456789012",
      region,
      cloudTrailDays: 7,
      clients: createClientProvider({ credentials: null, fixtures: fixtureResponder }),
      rules: defaultRules(),
      emit: (event) => {
        state = scanReducer(state, { type: "event", event });
      },
    });
  }
  return scanReducer(state, { type: "finish", stopped: false });
}
