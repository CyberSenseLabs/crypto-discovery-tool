import { CloudTrailClient, LookupEventsCommand } from "@aws-sdk/client-cloudtrail";
import type { ClientProvider } from "@/lib/aws/clients";
import type { CloudTrailRow } from "@/lib/scan/events";

/** Hard cap on events read per region (BUILD_SPEC 7.5). */
export const MAX_EVENTS_PER_REGION = 5000;
export const DEFAULT_WINDOW_DAYS = 7;
export const MAX_WINDOW_DAYS = 90;

/**
 * Hybrid groups such as X25519MLKEM768 count as post-quantum. Kyber groups such as
 * X25519Kyber768Draft00 are the pre-standard draft of ML-KEM, not the standardised
 * algorithm, so they are kept apart, as the Transfer Family rule does.
 */
export function classifyKeyExchange(keyExchange: string | null): CloudTrailRow["keyExchangeClass"] {
  if (!keyExchange) return "not_logged";
  if (/KYBER/i.test(keyExchange)) return "pre_standard";
  return /ML-?KEM/i.test(keyExchange) ? "post_quantum" : "classical";
}

/** Groups user agents into families so individual tool versions do not explode the table. */
export function userAgentFamily(userAgent: unknown): string {
  if (typeof userAgent !== "string" || userAgent === "") return "unknown";
  if (/\.amazonaws\.com$/.test(userAgent)) {
    return userAgent.startsWith("console.") ? "AWS console" : "AWS service";
  }
  if (/^AWS Internal/i.test(userAgent)) return "AWS service";
  const lower = userAgent.toLowerCase();
  const known: [RegExp, string][] = [
    [/^aws-cli\//, "AWS CLI"],
    [/boto3|botocore/, "AWS SDK for Python"],
    [/aws-sdk-js/, "AWS SDK for JavaScript"],
    [/aws-sdk-java/, "AWS SDK for Java"],
    [/aws-sdk-go/, "AWS SDK for Go"],
    [/aws-sdk-dotnet|aws-sdk-net/, "AWS SDK for .NET"],
    [/aws-sdk-rust/, "AWS SDK for Rust"],
    [/terraform/, "Terraform"],
    [/cloudformation/, "CloudFormation"],
    [/mozilla|chrome|safari/, "Browser"],
  ];
  for (const [pattern, family] of known) if (pattern.test(lower)) return family;
  return userAgent.split(/[\/\s]/)[0].slice(0, 40) || "unknown";
}

interface UserIdentity {
  type?: string;
  arn?: string;
  invokedBy?: string;
  sessionContext?: { sessionIssuer?: { arn?: string } };
}

/** The role, user or service behind an event, without per-session suffixes. */
export function principalOf(identity: UserIdentity | undefined): string {
  if (!identity) return "unknown";
  if (identity.type === "AWSService") return identity.invokedBy ?? "AWS service";
  if (identity.type === "Root") return "root";
  return identity.sessionContext?.sessionIssuer?.arn ?? identity.arn ?? identity.type ?? "unknown";
}

export interface CloudTrailResult {
  rows: CloudTrailRow[];
  eventsRead: number;
  eventsWithTls: number;
  truncated: boolean;
}

export interface CloudTrailOptions {
  region: string;
  clients: ClientProvider;
  windowDays: number;
  now?: Date;
  maxEvents?: number;
}

/**
 * Reads recent management events and counts the TLS settings callers actually
 * used. Only the aggregated counts leave this function; no single event does.
 */
export async function collectCloudTrail(options: CloudTrailOptions): Promise<CloudTrailResult> {
  const cloudtrail = options.clients.client(CloudTrailClient, options.region);
  const maxEvents = options.maxEvents ?? MAX_EVENTS_PER_REGION;
  const end = options.now ?? new Date();
  const days = Math.min(Math.max(options.windowDays, 1), MAX_WINDOW_DAYS);
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);

  const counts = new Map<string, CloudTrailRow>();
  let eventsRead = 0;
  let eventsWithTls = 0;
  let truncated = false;
  let token: string | undefined;

  do {
    const page = await cloudtrail.send(
      new LookupEventsCommand({ StartTime: start, EndTime: end, MaxResults: 50, NextToken: token }),
    );
    for (const event of page.Events ?? []) {
      if (eventsRead >= maxEvents) {
        truncated = true;
        break;
      }
      eventsRead += 1;

      let record: {
        eventSource?: string;
        userAgent?: unknown;
        userIdentity?: UserIdentity;
        tlsDetails?: { tlsVersion?: string; keyExchange?: string };
      };
      try {
        record = JSON.parse(event.CloudTrailEvent ?? "{}");
      } catch {
        continue;
      }
      // Events without tlsDetails say nothing about the connection: skip them.
      if (!record.tlsDetails?.tlsVersion) continue;
      eventsWithTls += 1;

      const keyExchange = record.tlsDetails.keyExchange?.trim() || null;
      const row: CloudTrailRow = {
        region: options.region,
        eventSource: record.eventSource ?? event.EventSource ?? "unknown",
        keyExchange,
        keyExchangeClass: classifyKeyExchange(keyExchange),
        tlsVersion: record.tlsDetails.tlsVersion,
        userAgentFamily: userAgentFamily(record.userAgent),
        principal: principalOf(record.userIdentity),
        count: 1,
      };
      const key = [row.eventSource, row.keyExchange, row.tlsVersion, row.userAgentFamily, row.principal].join("|");
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, row);
    }
    token = truncated ? undefined : page.NextToken;
    if (token && eventsRead >= maxEvents) {
      truncated = true;
      token = undefined;
    }
  } while (token);

  const rows = [...counts.values()].sort((a, b) => b.count - a.count);
  return { rows, eventsRead, eventsWithTls, truncated };
}
