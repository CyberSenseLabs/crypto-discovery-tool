import { randomBytes } from "node:crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { parseCustomerRoleArn } from "@/lib/aws/role-arn";

/**
 * The only per-user data the app keeps (BUILD_SPEC 7.2), held in the user's Clerk
 * private metadata under `aws`. Private metadata is readable only from the server.
 */
export interface AwsConnection {
  externalId: string;
  roleArn: string | null;
}

interface StoredAws {
  externalId?: unknown;
  roleArn?: unknown;
}

const EXTERNAL_ID = /^[0-9a-f]{64}$/;

function read(privateMetadata: Record<string, unknown>): Partial<AwsConnection> {
  const stored = (privateMetadata.aws ?? {}) as StoredAws;
  const externalId =
    typeof stored.externalId === "string" && EXTERNAL_ID.test(stored.externalId)
      ? stored.externalId
      : undefined;
  return { externalId, roleArn: parseCustomerRoleArn(stored.roleArn)?.roleArn ?? null };
}

/** 256 random bits as hex: within the characters and length STS accepts. */
export function generateExternalId(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Returns the user's connection, creating the external ID on first use. Once set,
 * the external ID is never changed.
 */
export async function getOrCreateConnection(userId: string): Promise<AwsConnection> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const existing = read(user.privateMetadata);
  if (existing.externalId) {
    return { externalId: existing.externalId, roleArn: existing.roleArn ?? null };
  }

  const externalId = generateExternalId();
  await client.users.updateUserMetadata(userId, {
    privateMetadata: { aws: { externalId } },
  });
  return { externalId, roleArn: null };
}

/** Returns the stored connection without creating anything, or null if there is none. */
export async function getConnection(userId: string): Promise<AwsConnection | null> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const stored = read(user.privateMetadata);
  return stored.externalId
    ? { externalId: stored.externalId, roleArn: stored.roleArn ?? null }
    : null;
}

/** Returns the stored external ID, or null if the user has not visited Connect AWS. */
export async function getExternalId(userId: string): Promise<string | null> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  return read(user.privateMetadata).externalId ?? null;
}

export async function saveRoleArn(userId: string, roleArn: string): Promise<void> {
  const client = await clerkClient();
  // updateUserMetadata deep-merges, so the external ID is left untouched.
  await client.users.updateUserMetadata(userId, {
    privateMetadata: { aws: { roleArn } },
  });
}

/** Default number of scans a user may start per UTC day (BUILD_SPEC section 11). */
export const DEFAULT_DAILY_SCAN_CAP = 20;

export function dailyScanCap(): number {
  const configured = Number(process.env.SCAN_DAILY_CAP);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_DAILY_SCAN_CAP;
}

/**
 * Counts a scan against the user's daily cap. Returns false when the cap is
 * reached. The counter holds a date and a number, nothing about the scan itself.
 */
export async function registerScan(userId: string, now = new Date()): Promise<boolean> {
  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const stored = (user.privateMetadata.aws ?? {}) as { scanDay?: unknown; scanCount?: unknown };
  const today = now.toISOString().slice(0, 10);
  const used =
    stored.scanDay === today && typeof stored.scanCount === "number" ? stored.scanCount : 0;
  if (used >= dailyScanCap()) return false;

  await client.users.updateUserMetadata(userId, {
    privateMetadata: { aws: { scanDay: today, scanCount: used + 1 } },
  });
  return true;
}
