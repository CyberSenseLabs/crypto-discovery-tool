import type { Assessment, Finding } from "@/lib/models";
import type { ServiceId } from "@/lib/scan/services";

/** Why a service could not be read. The scan carries on regardless (BUILD_SPEC 7.3). */
export type GapReason = "access_denied" | "throttled" | "not_available" | "error";

/** One CloudTrail aggregate row (BUILD_SPEC 7.5). Only aggregates are streamed. */
export interface CloudTrailRow {
  region: string;
  eventSource: string;
  /** The logged key exchange group, or null when the service does not log it. */
  keyExchange: string | null;
  /** "pre_standard" is Kyber, the draft of ML-KEM that came before FIPS 203. */
  keyExchangeClass: "post_quantum" | "pre_standard" | "classical" | "not_logged";
  tlsVersion: string;
  userAgentFamily: string;
  principal: string;
  count: number;
}

/** Lines of the NDJSON stream from POST /api/scan. */
export type ScanEvent =
  | { type: "service"; region: string; service: ServiceId; status: "started" }
  | {
      type: "service";
      region: string;
      service: ServiceId;
      status: "done";
      count: number;
      /** Individual resources that could not be read. */
      skipped: number;
    }
  | {
      type: "service";
      region: string;
      service: ServiceId;
      status: "gap";
      reason: GapReason;
    }
  | { type: "finding"; finding: Finding; assessment: Assessment }
  | {
      type: "cloudtrail";
      region: string;
      rows: CloudTrailRow[];
      eventsRead: number;
      eventsWithTls: number;
      truncated: boolean;
    }
  | { type: "end"; region: string; apiCalls: number };
