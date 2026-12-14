import type { GapReason, ScanEvent } from "@/lib/scan/events";
import { GLOBAL_REGION } from "@/lib/scan/services";
import type { ScanAction } from "@/lib/scan/state";

/** Reads a newline-delimited JSON body, calling `onEvent` for each complete line. */
export async function readNdjson(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: ScanEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (line: string) => {
    if (line.trim()) onEvent(JSON.parse(line) as ScanEvent);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(flush);
  }
  flush(buffer + decoder.decode());
}

export class ScanStartError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "ScanStartError";
  }
}

export interface RunScanOptions {
  regions: string[];
  cloudTrailDays: number;
  mode: "live" | "mock";
  dispatch: (action: ScanAction) => void;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** Regions scanned at once. Each is its own request and function invocation. */
const REGION_CONCURRENCY = 3;

const REASON_BY_STATUS: Record<number, GapReason> = { 403: "access_denied", 429: "throttled" };

/**
 * Runs a whole scan from the browser: one permit, then one streamed request per
 * region plus one for account-wide services (BUILD_SPEC 7.6).
 */
export async function runScan(options: RunScanOptions): Promise<void> {
  const { dispatch, signal } = options;
  const doFetch = options.fetchImpl ?? fetch;

  const start = await doFetch("/api/scan/start", { method: "POST", signal });
  const started = await start.json().catch(() => ({}));
  if (!start.ok) throw new ScanStartError(started.error ?? "start_failed");

  const regions = [GLOBAL_REGION, ...options.regions];
  dispatch({
    type: "begin",
    accountId: started.accountId,
    mode: options.mode,
    regions,
    rules: started.rules ?? null,
    startedAt: new Date().toISOString(),
  });

  const queue = [...regions];
  const worker = async () => {
    for (let region = queue.shift(); region !== undefined; region = queue.shift()) {
      if (signal.aborted) return;
      try {
        const response = await doFetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            permit: started.permit,
            region,
            cloudTrailDays: options.cloudTrailDays,
          }),
          signal,
        });
        if (!response.ok || !response.body) {
          dispatch({
            type: "regionFailed",
            region,
            reason: REASON_BY_STATUS[response.status] ?? "error",
          });
          continue;
        }
        await readNdjson(response.body, (event) => dispatch({ type: "event", event }));
        // If the stream stopped before its "end" line, the rest of the region is a gap.
        dispatch({ type: "regionFailed", region, reason: "error" });
      } catch {
        if (signal.aborted) return;
        dispatch({ type: "regionFailed", region, reason: "error" });
      }
    }
  };
  await Promise.all(Array.from({ length: REGION_CONCURRENCY }, worker));
  dispatch({ type: "finish", stopped: signal.aborted });
}
