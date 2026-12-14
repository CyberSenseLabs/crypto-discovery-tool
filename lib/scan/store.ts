"use client";

import { useSyncExternalStore } from "react";
import {
  initialScanState,
  scanReducer,
  type ScanAction,
  type ScanState,
} from "@/lib/scan/state";

/*
 * The scan results live in this module's memory and nowhere else: not in
 * localStorage, not in a cookie, not on the server. Reloading or closing the tab
 * discards them (BUILD_SPEC section 3, rule 4).
 */
let state: ScanState = initialScanState;
const listeners = new Set<() => void>();

export function dispatchScan(action: ScanAction) {
  state = scanReducer(state, action);
  for (const listener of listeners) listener();
}

export const getScanState = () => state;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useScanState(): ScanState {
  return useSyncExternalStore(subscribe, getScanState, () => initialScanState);
}
