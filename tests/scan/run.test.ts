import { describe, expect, test, vi } from "vitest";
import { DecryptCommand, KMSClient, ScheduleKeyDeletionCommand } from "@aws-sdk/client-kms";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClientProvider } from "@/lib/aws/clients";
import { FIXTURE_REGIONS, fixtureResponder } from "@/lib/aws/fixtures";
import { listEnabledRegions } from "@/lib/aws/regions";
import { ReadOnlyViolationError } from "@/lib/aws/read-only-guard";
import { AssessmentSchema, FindingSchema } from "@/lib/models";
import { defaultRules } from "@/lib/rules/load";
import type { ScanEvent } from "@/lib/scan/events";
import { runRegionScan } from "@/lib/scan/run";
import { GLOBAL_REGION, SCAN_SERVICES, servicesFor } from "@/lib/scan/services";

const ACCOUNT = "123456789012";

async function scan(region: string) {
  const events: ScanEvent[] = [];
  const clients = createClientProvider({ credentials: null, fixtures: fixtureResponder });
  const summary = await runRegionScan({
    accountId: ACCOUNT,
    region,
    cloudTrailDays: 7,
    clients,
    rules: defaultRules(),
    emit: (event) => events.push(event),
  });
  return { events, summary };
}

async function scanEverything() {
  const all: ScanEvent[] = [];
  for (const region of [GLOBAL_REGION, ...FIXTURE_REGIONS]) {
    all.push(...(await scan(region)).events);
  }
  return all;
}

describe("mocked scan", () => {
  test("streams findings for every service", async () => {
    const events = await scanEverything();
    const findings = events.flatMap((e) => (e.type === "finding" ? [e.finding] : []));

    for (const service of SCAN_SERVICES) {
      if (service.id === "cloudtrail") continue;
      expect(
        findings.some((f) => f.service === service.id),
        `no finding for ${service.id}`,
      ).toBe(true);
    }
    const trail = events.filter((e) => e.type === "cloudtrail");
    expect(trail.some((e) => e.rows.length > 0)).toBe(true);
  });

  test("every service in a region starts and then finishes or reports a gap", async () => {
    for (const region of [GLOBAL_REGION, ...FIXTURE_REGIONS]) {
      const { events } = await scan(region);
      for (const service of servicesFor(region)) {
        const statuses = events.flatMap((e) =>
          e.type === "service" && e.service === service.id ? [e.status] : [],
        );
        expect(statuses[0], `${region} ${service.id}`).toBe("started");
        expect(["done", "gap"], `${region} ${service.id}`).toContain(statuses[1]);
        expect(statuses).toHaveLength(2);
      }
      expect(events.at(-1)).toMatchObject({ type: "end", region });
    }
  });

  test("every finding matches the Finding model and uses the fake account", async () => {
    const events = await scanEverything();
    const findings = events.flatMap((e) => (e.type === "finding" ? [e.finding] : []));
    expect(findings.length).toBeGreaterThan(20);
    for (const finding of findings) {
      expect(() => FindingSchema.parse(finding)).not.toThrow();
      expect(finding.accountId).toBe(ACCOUNT);
    }
    // Every finding is assessed before it is streamed.
    for (const event of events) {
      if (event.type !== "finding") continue;
      expect(() => AssessmentSchema.parse(event.assessment)).not.toThrow();
    }
    const ids = findings.map((f) => f.findingId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("finding IDs are stable between scans", async () => {
    const first = (await scan("ap-southeast-2")).events;
    const second = (await scan("ap-southeast-2")).events;
    const ids = (events: ScanEvent[]) =>
      events.flatMap((e) => (e.type === "finding" ? [e.finding.findingId] : [])).sort();
    expect(ids(first)).toEqual(ids(second));
  });

  test("a denied service is a gap and the rest of the region still completes", async () => {
    const { events, summary } = await scan("us-east-1");
    expect(events).toContainEqual({
      type: "service",
      region: "us-east-1",
      service: "transfer",
      status: "gap",
      reason: "access_denied",
    });
    expect(summary.gapCount).toBe(1);
    expect(summary.errorClasses).toEqual(["AccessDeniedException"]);
    expect(events.some((e) => e.type === "finding" && e.finding.service === "kms")).toBe(true);
  });

  test("one unreadable resource is counted, not fatal", async () => {
    const { events } = await scan(GLOBAL_REGION);
    expect(events).toContainEqual({
      type: "service",
      region: GLOBAL_REGION,
      service: "s3",
      status: "done",
      count: 2,
      skipped: 1,
    });
  });

  test("VPN pre-shared keys never leave the collector", async () => {
    const { events } = await scan("ap-southeast-2");
    const vpn = events.filter((e) => e.type === "finding" && e.finding.service === "vpn");
    expect(vpn).toHaveLength(2);
    expect(JSON.stringify(events)).not.toMatch(/psk|PreSharedKey|CustomerGatewayConfiguration/i);
  });

  test("a domain listed by both API Gateway APIs is reported once", async () => {
    const { events } = await scan("ap-southeast-2");
    const names = events.flatMap((e) =>
      e.type === "finding" && e.finding.service === "apigateway" ? [e.finding.resourceName] : [],
    );
    expect(names.sort()).toEqual(["api.example.com", "events.example.com", "partners.example.com"]);
  });

  test("API calls are counted for the log", async () => {
    const { summary } = await scan("ap-southeast-2");
    expect(summary.apiCalls).toBeGreaterThan(20);
  });

  test("lists the account's regions", async () => {
    const clients = createClientProvider({ credentials: null, fixtures: fixtureResponder });
    await expect(listEnabledRegions(clients)).resolves.toEqual(FIXTURE_REGIONS);
  });
});

describe("clients from the provider", () => {
  test("refuse commands that change things or read secrets, before fixtures or network", async () => {
    const fixtures = vi.fn(fixtureResponder);
    const clients = createClientProvider({ credentials: null, fixtures });
    const kms = clients.client(KMSClient, "ap-southeast-2");
    const s3 = clients.client(S3Client, "ap-southeast-2");

    await expect(
      kms.send(new ScheduleKeyDeletionCommand({ KeyId: "k" })),
    ).rejects.toBeInstanceOf(ReadOnlyViolationError);
    await expect(
      kms.send(new DecryptCommand({ CiphertextBlob: new Uint8Array(1) })),
    ).rejects.toBeInstanceOf(ReadOnlyViolationError);
    // "Get" prefix, but not on the allow-list: it would return object contents.
    await expect(
      s3.send(new GetObjectCommand({ Bucket: "b", Key: "k" })),
    ).rejects.toBeInstanceOf(ReadOnlyViolationError);

    expect(fixtures).not.toHaveBeenCalled();
    expect(clients.apiCalls()).toBe(0);
  });

  test("need credentials or fixtures", () => {
    expect(() => createClientProvider({ credentials: null })).toThrow();
  });
});
