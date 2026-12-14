import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const ROLE = "arn:aws:iam::123456789012:role/CryptoDiscoveryReadOnly";
const metadata: Record<string, Record<string, unknown>> = {};
let currentUser: string | null = null;

vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: currentUser }),
  clerkClient: async () => ({
    users: {
      getUser: async (userId: string) => ({ privateMetadata: metadata[userId] ?? {} }),
      updateUserMetadata: async (userId: string, params: { privateMetadata: { aws: object } }) => {
        metadata[userId] = {
          aws: { ...(metadata[userId]?.aws as object), ...params.privateMetadata.aws },
        };
      },
    },
  }),
}));

import { POST as regions } from "@/app/api/scan/regions/route";
import { POST as scanRegion } from "@/app/api/scan/route";
import { POST as start } from "@/app/api/scan/start/route";
import type { ScanEvent } from "@/lib/scan/events";

let logged: string[] = [];

beforeEach(() => {
  vi.stubEnv("CLERK_SECRET_KEY", "sk_test_for_unit_tests_only");
  vi.stubEnv("VERCEL_ENV", "preview");
  for (const key of Object.keys(metadata)) delete metadata[key];
  metadata.user_a = { aws: { externalId: "a".repeat(64), roleArn: ROLE } };
  metadata.user_b = { aws: { externalId: "b".repeat(64), roleArn: ROLE } };
  metadata.user_new = { aws: { externalId: "c".repeat(64) } };
  currentUser = "user_a";
  logged = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void logged.push(line));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const scan = (body: unknown) =>
  scanRegion(
    new Request("https://example.test/api/scan", { method: "POST", body: JSON.stringify(body) }),
  );

async function permit() {
  const response = await start();
  expect(response.status).toBe(200);
  return (await response.json()).permit as string;
}

async function events(response: Response): Promise<ScanEvent[]> {
  const text = await response.text();
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe("POST /api/scan/regions", () => {
  test("lists regions in demonstration mode without AWS credentials", async () => {
    const response = await regions();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      accountId: "123456789012",
      mode: "mock",
      regions: ["ap-southeast-2", "us-east-1"],
    });
  });

  test("409 when the user has no verified role", async () => {
    currentUser = "user_new";
    const response = await regions();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "not_connected" });
  });
});

describe("POST /api/scan/start", () => {
  test("409 when the user has no verified role", async () => {
    currentUser = "user_new";
    expect((await start()).status).toBe(409);
  });

  test("enforces the daily cap", async () => {
    vi.stubEnv("SCAN_DAILY_CAP", "2");
    expect((await start()).status).toBe(200);
    expect((await start()).status).toBe(200);
    const third = await start();
    expect(third.status).toBe(429);
    expect(await third.json()).toEqual({ error: "daily_cap_reached" });
    // Another user is unaffected.
    currentUser = "user_b";
    expect((await start()).status).toBe(200);
  });

  test("the counter stores only a date and a number, and keeps the connection", async () => {
    await start();
    const stored = metadata.user_a.aws as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(["externalId", "roleArn", "scanCount", "scanDay"]);
    expect(stored.scanCount).toBe(1);
    expect(stored.scanDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("POST /api/scan", () => {
  test("streams NDJSON findings for a region", async () => {
    const response = await scan({ permit: await permit(), region: "ap-southeast-2" });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/x-ndjson");
    expect(response.headers.get("Cache-Control")).toContain("no-store");

    const stream = await events(response);
    expect(stream.filter((e) => e.type === "finding").length).toBeGreaterThan(15);
    expect(stream.some((e) => e.type === "cloudtrail")).toBe(true);
    expect(stream.at(-1)).toMatchObject({ type: "end", region: "ap-southeast-2" });
  });

  test("scans account-wide services as the global region", async () => {
    const stream = await events(await scan({ permit: await permit(), region: "global" }));
    const services = new Set(stream.flatMap((e) => (e.type === "finding" ? [e.finding.service] : [])));
    expect([...services].sort()).toEqual(["cloudfront", "s3"]);
  });

  test("rejects a missing, forged or tampered permit", async () => {
    const good = await permit();
    const [payload, signature] = good.split(".");
    const forged = Buffer.from(
      JSON.stringify({ userId: "user_a", accountId: "123456789012", expiresAt: Date.now() + 1e6 }),
    ).toString("base64url");

    for (const bad of [undefined, "", "abc", `${forged}.${signature}`, `${payload}.AAAA`]) {
      const response = await scan({ permit: bad, region: "ap-southeast-2" });
      expect([400, 403], String(bad)).toContain(response.status);
    }
  });

  test("a permit issued to one user is useless to another", async () => {
    const mine = await permit();
    currentUser = "user_b";
    const response = await scan({ permit: mine, region: "ap-southeast-2" });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "invalid_permit" });
  });

  test("an expired permit is rejected", async () => {
    const mine = await permit();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 31 * 60 * 1000);
    const response = await scan({ permit: mine, region: "ap-southeast-2" });
    vi.useRealTimers();
    expect(response.status).toBe(403);
  });

  test("rejects malformed regions and bodies", async () => {
    const mine = await permit();
    for (const region of ["", "https://evil.example", "ap-southeast-2.evil.example", "../x"]) {
      expect((await scan({ permit: mine, region })).status, region).toBe(400);
    }
    expect((await scan({ permit: mine, region: "us-east-1", cloudTrailDays: 365 })).status).toBe(400);
    expect((await scan("nonsense")).status).toBe(400);
  });

  test("ignores a role ARN or external ID sent by the client", async () => {
    const response = await scan({
      permit: await permit(),
      region: "global",
      roleArn: "arn:aws:iam::999999999999:role/CryptoDiscoveryReadOnly",
      externalId: "attacker",
      accountId: "999999999999",
    });
    const stream = await events(response);
    const accounts = new Set(stream.flatMap((e) => (e.type === "finding" ? [e.finding.accountId] : [])));
    expect([...accounts]).toEqual(["123456789012"]);
  });

  test("logs who scanned what and how much, and nothing about what was found", async () => {
    const stream = await events(await scan({ permit: await permit(), region: "ap-southeast-2" }));
    const findings = stream.flatMap((e) => (e.type === "finding" ? [e.finding] : []));
    const output = logged.join("\n");

    const region = logged.map((l) => JSON.parse(l)).find((l) => l.event === "scan.region");
    expect(region).toMatchObject({
      event: "scan.region",
      userId: "user_a",
      accountId: "123456789012",
      region: "ap-southeast-2",
      outcome: "ok",
      findingCount: findings.length,
      gapCount: 0,
    });
    expect(region.apiCalls).toBeGreaterThan(0);
    expect(logged.map((l) => JSON.parse(l).event)).toEqual(["scan.start", "scan.region"]);

    for (const finding of findings) {
      expect(output).not.toContain(finding.resourceArn);
      expect(output).not.toContain(finding.resourceName);
      if (finding.parameter) expect(output).not.toContain(finding.parameter);
    }
    expect(output).not.toMatch(/arn:aws|alias\/|example\.com|RSA|ECDSA|ML-|TLS|permit|externalId|"a{64}"/);
  });
});
