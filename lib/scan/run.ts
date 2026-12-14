import { collectCloudTrail } from "@/lib/aws/cloudtrail";
import type { ClientProvider } from "@/lib/aws/clients";
import { COLLECTORS } from "@/lib/aws/collectors";
import { mapLimit, type CollectorContext } from "@/lib/aws/collectors/shared";
import { errorClass, gapReason } from "@/lib/aws/errors";
import { assess, type Rules } from "@/lib/rules/engine";
import type { ScanEvent } from "@/lib/scan/events";
import { servicesFor, type ServiceId } from "@/lib/scan/services";

export interface RegionScanInput {
  accountId: string;
  region: string;
  cloudTrailDays: number;
  clients: ClientProvider;
  /** Every finding is assessed against these before it is streamed. */
  rules: Rules;
  emit: (event: ScanEvent) => void;
  now?: Date;
}

export interface RegionScanSummary {
  findingCount: number;
  gapCount: number;
  /** Error class names only, for the log. */
  errorClasses: string[];
  apiCalls: number;
}

/** How many services are read at once within one region (BUILD_SPEC 7.6). */
const SERVICE_CONCURRENCY = 4;

/**
 * Runs every collector for one region and emits progress, findings and CloudTrail
 * aggregates. A service that fails becomes a coverage gap; it never stops the scan.
 */
export async function runRegionScan(input: RegionScanInput): Promise<RegionScanSummary> {
  const { region, clients, emit } = input;
  const ctx: CollectorContext = {
    accountId: input.accountId,
    region,
    observedAt: (input.now ?? new Date()).toISOString(),
    clients,
  };
  const summary: RegionScanSummary = { findingCount: 0, gapCount: 0, errorClasses: [], apiCalls: 0 };

  const runService = async (service: ServiceId) => {
    emit({ type: "service", region, service, status: "started" });
    try {
      if (service === "cloudtrail") {
        const result = await collectCloudTrail({
          region,
          clients,
          windowDays: input.cloudTrailDays,
          now: input.now,
        });
        emit({ type: "cloudtrail", region, ...result });
        emit({ type: "service", region, service, status: "done", count: result.rows.length, skipped: 0 });
        return;
      }
      const result = await COLLECTORS[service].run(ctx);
      for (const finding of result.findings) {
        emit({ type: "finding", finding, assessment: assess(finding, input.rules) });
      }
      summary.findingCount += result.findings.length;
      emit({
        type: "service",
        region,
        service,
        status: "done",
        count: result.findings.length,
        skipped: result.skipped,
      });
    } catch (error) {
      summary.gapCount += 1;
      summary.errorClasses.push(errorClass(error));
      emit({ type: "service", region, service, status: "gap", reason: gapReason(error) });
    }
  };

  await mapLimit(
    servicesFor(region).map((s) => s.id),
    SERVICE_CONCURRENCY,
    runService,
  );

  summary.apiCalls = clients.apiCalls();
  emit({ type: "end", region, apiCalls: summary.apiCalls });
  return summary;
}
