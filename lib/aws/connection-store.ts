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
