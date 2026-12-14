import { createHash } from "node:crypto";
import type { ClientProvider } from "@/lib/aws/clients";
import type { Finding } from "@/lib/models";
import type { ServiceId } from "@/lib/scan/services";

export interface CollectorContext {
  accountId: string;
  /** An AWS region, or "global" for account-wide services. */
  region: string;
  observedAt: string;
  clients: ClientProvider;
}

export interface CollectorResult {
  findings: Finding[];
  /** Individual resources that could not be read (for example one key denied). */
  skipped: number;
}

export interface Collector {
  id: ServiceId;
  run(ctx: CollectorContext): Promise<CollectorResult>;
}

type FindingFacts = Omit<
  Finding,
  "findingId" | "collector" | "observedAt" | "accountId" | "region" | "service"
> & { region?: string };

/** Builds a Finding with the common fields and a stable ID. */
export function makeFinding(
  ctx: CollectorContext,
  service: ServiceId,
  facts: FindingFacts,
): Finding {
  const region = facts.region ?? ctx.region;
  const findingId = createHash("sha256")
    .update(
      [service, ctx.accountId, region, facts.resourceArn, facts.assetType, facts.purpose, facts.algorithm, facts.parameter].join("|"),
    )
    .digest("hex")
    .slice(0, 20);
  return {
    ...facts,
    findingId,
    collector: service,
    observedAt: ctx.observedAt,
    accountId: ctx.accountId,
    region,
    service,
  };
}

/** Runs `fn` over `items` with a concurrency cap; failures are counted, not thrown. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<{ results: R[]; failed: number }> {
  const results: R[] = [];
  let failed = 0;
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index++];
      try {
        results.push(await fn(item));
      } catch {
        failed += 1;
      }
    }
  });
  await Promise.all(workers);
  return { results, failed };
}

export async function collectPages<T>(pages: AsyncIterable<T>): Promise<T[]> {
  const all: T[] = [];
  for await (const page of pages) all.push(page);
  return all;
}

export interface AlgorithmFacts {
  algorithm: string | null;
  parameter: string | null;
}

const CURVES: Record<string, string> = {
  prime256v1: "P-256",
  secp384r1: "P-384",
  secp521r1: "P-521",
  P256: "P-256",
  P384: "P-384",
  P521: "P-521",
};

/** ACM and Private CA key algorithm names, for example RSA_2048 or EC_prime256v1. */
export function certificateKeyAlgorithm(name: string | undefined): AlgorithmFacts {
  if (!name) return { algorithm: null, parameter: null };
  const [family, rest] = [name.split("_")[0], name.split("_").slice(1).join("_")];
  if (family === "RSA") return { algorithm: "RSA", parameter: rest };
  if (family === "EC") return { algorithm: "ECDSA", parameter: CURVES[rest] ?? rest };
  if (name.startsWith("ML_DSA")) return { algorithm: "ML-DSA", parameter: rest.replace("DSA_", "") };
  return { algorithm: name, parameter: null };
}

/** The lowest TLS version in a list such as ["TLSv1.2", "TLSv1.3"]. */
export function lowestTlsVersion(protocols: string[]): string | null {
  const order = ["SSLv2", "SSLv3", "TLSv1", "TLSv1.0", "TLSv1.1", "TLSv1.2", "TLSv1.3"];
  const known = protocols.filter((p) => order.includes(p));
  if (known.length === 0) return null;
  return known.sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
}
