import { z } from "zod";
import { DEFAULT_WINDOW_DAYS, MAX_WINDOW_DAYS } from "@/lib/aws/cloudtrail";
import { errorClass } from "@/lib/aws/errors";
import { REGION_NAME } from "@/lib/aws/regions";
import { requireUser } from "@/lib/auth/require-user";
import { logEvent } from "@/lib/log";
import type { ScanEvent } from "@/lib/scan/events";
import { defaultRules } from "@/lib/rules/load";
import { runRegionScan } from "@/lib/scan/run";
import { GLOBAL_REGION } from "@/lib/scan/services";
import { NotConnectedError, openScanSession } from "@/lib/scan/session";
import { readScanPermit } from "@/lib/scan/token";

/*
 * Scans one region per request and streams NDJSON (BUILD_SPEC 7.6). The browser
 * sends one request per region, so a large account never depends on a single
 * invocation finishing. Nothing from the scan is kept on the server.
 */
export const maxDuration = 300;

const Body = z.object({
  permit: z.string().max(600),
  region: z.string().max(30),
  cloudTrailDays: z.number().int().min(1).max(MAX_WINDOW_DAYS).default(DEFAULT_WINDOW_DAYS),
});

const NO_STORE = { "Cache-Control": "no-store" };
const problem = (status: number, error: string) =>
  Response.json({ error }, { status, headers: NO_STORE });

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user.ok) return user.response;

  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return problem(400, "invalid_request");
  const { region, cloudTrailDays } = body.data;
  if (region !== GLOBAL_REGION && !REGION_NAME.test(region)) {
    return problem(400, "invalid_region");
  }

  const permit = readScanPermit(body.data.permit, user.userId);
  if (!permit) return problem(403, "invalid_permit");

  let session;
  try {
    session = await openScanSession(user.userId);
  } catch (error) {
    logEvent({
      event: "scan.region",
      userId: user.userId,
      accountId: permit.accountId,
      region,
      outcome: "error",
      errorClass: errorClass(error),
    });
    return error instanceof NotConnectedError
      ? problem(409, "not_connected")
      : problem(403, "assume_role_failed");
  }
  // The permit was issued for one account; the role must still point at it.
  if (session.accountId !== permit.accountId) return problem(403, "invalid_permit");

  const started = Date.now();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (event: ScanEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false; // the browser went away
        }
      };

      try {
        const summary = await runRegionScan({
          accountId: session.accountId,
          region,
          cloudTrailDays,
          clients: session.clients,
          rules: defaultRules(),
          emit,
        });
        logEvent({
          event: "scan.region",
          userId: user.userId,
          accountId: session.accountId,
          region,
          outcome: "ok",
          durationMs: Date.now() - started,
          apiCalls: summary.apiCalls,
          findingCount: summary.findingCount,
          gapCount: summary.gapCount,
          errorClasses: summary.errorClasses,
        });
      } catch (error) {
        logEvent({
          event: "scan.region",
          userId: user.userId,
          accountId: session.accountId,
          region,
          outcome: "error",
          errorClass: errorClass(error),
          durationMs: Date.now() - started,
        });
      } finally {
        if (open) controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
